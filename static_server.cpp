#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <ifaddrs.h>
#include <limits.h>
#include <net/if.h>
#include <netinet/in.h>
#include <signal.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <unistd.h>

#include <algorithm>
#include <atomic>
#include <cctype>
#include <condition_variable>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <mutex>
#include <optional>
#include <pthread.h>
#include <queue>
#include <sstream>
#include <string>
#include <string_view>
#include <thread>
#include <vector>

namespace {

struct Config {
  std::string root_dir;
  int port = 8887;  // fixed port
};

std::atomic<bool> g_running{true};
volatile sig_atomic_t g_sigint = 0;

void SigIntHandler(int) { g_sigint = 1; }

void PrintUsage(const char* argv0) {
  std::cerr << "Usage: " << argv0 << "\n";
}

std::string TrimTrailingSlashes(std::string s) {
  while (s.size() > 1 && !s.empty() && s.back() == '/') s.pop_back();
  return s;
}

bool IsDirectory(const std::string& path) {
  struct stat st;
  if (stat(path.c_str(), &st) != 0) return false;
  return S_ISDIR(st.st_mode);
}

std::string CurrentWorkingDir() {
  char buf[PATH_MAX] = {0};
  if (::getcwd(buf, sizeof(buf))) return std::string(buf);
  return ".";
}

std::string FirstLanIPv4() {
  ifaddrs* ifaddr = nullptr;
  if (getifaddrs(&ifaddr) != 0) return {};

  struct Candidate {
    std::string ifname;
    std::string ip;
  };

  auto starts_with = [](std::string_view s, std::string_view p) -> bool {
    return s.size() >= p.size() && s.substr(0, p.size()) == p;
  };

  auto is_dockerish_if = [&](std::string_view ifname) -> bool {
    if (ifname == "docker0") return true;
    if (starts_with(ifname, "docker")) return true;
    if (starts_with(ifname, "br-")) return true;     // docker bridge like br-xxxx
    if (starts_with(ifname, "veth")) return true;    // docker veth
    if (starts_with(ifname, "cni")) return true;     // k8s/cni
    if (starts_with(ifname, "flannel")) return true; // k8s
    if (starts_with(ifname, "virbr")) return true;   // libvirt
    if (starts_with(ifname, "vmnet")) return true;   // vmware
    return false;
  };

  auto is_link_local = [](const std::string& ip) -> bool { return ip.rfind("169.254.", 0) == 0; };
  auto is_private_192 = [](const std::string& ip) -> bool { return ip.rfind("192.168.", 0) == 0; };
  auto is_private_10 = [](const std::string& ip) -> bool { return ip.rfind("10.", 0) == 0; };
  auto is_private_172 = [](const std::string& ip) -> bool {
    if (ip.rfind("172.", 0) != 0) return false;
    // 172.16.0.0 - 172.31.255.255
    std::size_t first_dot = ip.find('.');
    if (first_dot == std::string::npos) return false;
    std::size_t second_dot = ip.find('.', first_dot + 1);
    if (second_dot == std::string::npos) return false;
    std::string second = ip.substr(first_dot + 1, second_dot - (first_dot + 1));
    char* end = nullptr;
    long v = std::strtol(second.c_str(), &end, 10);
    if (!end || *end != '\0') return false;
    return v >= 16 && v <= 31;
  };

  auto score = [&](const Candidate& c) -> int {
    int s = 0;
    if (is_link_local(c.ip)) s -= 500;
    if (is_private_192(c.ip)) {
      s += 100;
    } else if (is_private_10(c.ip)) {
      s += 90;
    } else if (is_private_172(c.ip)) {
      s += 80;
    } else {
      s += 50;
    }

    std::string_view n(c.ifname);
    if (is_dockerish_if(n)) s -= 1000;
    if (starts_with(n, "wl") || starts_with(n, "wlan")) s += 25;
    if (starts_with(n, "en") || starts_with(n, "eth")) s += 20;
    if (starts_with(n, "bond") || n == "br0") s += 18;
    return s;
  };

  std::optional<Candidate> best;
  int best_score = std::numeric_limits<int>::min();

  for (ifaddrs* ifa = ifaddr; ifa != nullptr; ifa = ifa->ifa_next) {
    if (!ifa->ifa_addr) continue;
    if (ifa->ifa_addr->sa_family != AF_INET) continue;
    if ((ifa->ifa_flags & IFF_UP) == 0) continue;
    if (ifa->ifa_flags & IFF_LOOPBACK) continue;
    if (std::strcmp(ifa->ifa_name, "lo") == 0) continue;

    const auto* sa = reinterpret_cast<const sockaddr_in*>(ifa->ifa_addr);
    char buf[INET_ADDRSTRLEN] = {0};
    if (!inet_ntop(AF_INET, &sa->sin_addr, buf, sizeof(buf))) continue;
    std::string ip(buf);
    if (ip.rfind("127.", 0) == 0) continue;

    Candidate c{ifa->ifa_name, std::move(ip)};
    int sc = score(c);
    if (sc > best_score) {
      best_score = sc;
      best = std::move(c);
    }
  }

  freeifaddrs(ifaddr);
  return best ? best->ip : std::string{};
}

bool SendAll(int fd, const char* data, std::size_t len) {
  std::size_t sent = 0;
  while (sent < len) {
    ssize_t n = ::send(fd, data + sent, len - sent, MSG_NOSIGNAL);
    if (n < 0) {
      if (errno == EINTR) continue;
      return false;
    }
    if (n == 0) return false;
    sent += static_cast<std::size_t>(n);
  }
  return true;
}

bool SendAll(int fd, const std::string& s) { return SendAll(fd, s.data(), s.size()); }

std::string ReadRequestHeaders(int fd, std::size_t max_bytes = 8192) {
  std::string req;
  req.reserve(1024);
  char buf[1024];
  while (req.size() < max_bytes) {
    ssize_t n = ::recv(fd, buf, sizeof(buf), 0);
    if (n < 0) {
      if (errno == EINTR) continue;
      return {};
    }
    if (n == 0) break;
    req.append(buf, static_cast<std::size_t>(n));
    if (req.find("\r\n\r\n") != std::string::npos) break;
  }
  return req;
}

std::optional<std::string> UrlDecode(const std::string& in) {
  std::string out;
  out.reserve(in.size());

  auto from_hex = [](char c) -> int {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return 10 + (c - 'a');
    if (c >= 'A' && c <= 'F') return 10 + (c - 'A');
    return -1;
  };

  for (std::size_t i = 0; i < in.size(); ++i) {
    char c = in[i];
    if (c == '%') {
      if (i + 2 >= in.size()) return std::nullopt;
      int hi = from_hex(in[i + 1]);
      int lo = from_hex(in[i + 2]);
      if (hi < 0 || lo < 0) return std::nullopt;
      out.push_back(static_cast<char>((hi << 4) | lo));
      i += 2;
      continue;
    }
    out.push_back(c);
  }
  return out;
}

std::string ToLower(std::string s) {
  std::transform(s.begin(), s.end(), s.begin(),
                 [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
  return s;
}

std::string ContentTypeForPath(const std::string& path) {
  auto dot = path.find_last_of('.');
  if (dot == std::string::npos) return "application/octet-stream";
  std::string ext = ToLower(path.substr(dot));

  if (ext == ".html" || ext == ".htm") return "text/html; charset=utf-8";
  if (ext == ".css") return "text/css; charset=utf-8";
  if (ext == ".js") return "application/javascript; charset=utf-8";
  if (ext == ".mjs") return "application/javascript; charset=utf-8";
  if (ext == ".json") return "application/json; charset=utf-8";
  if (ext == ".png") return "image/png";
  if (ext == ".jpg" || ext == ".jpeg") return "image/jpeg";
  if (ext == ".gif") return "image/gif";
  if (ext == ".svg") return "image/svg+xml";
  if (ext == ".ico") return "image/x-icon";
  if (ext == ".woff") return "font/woff";
  if (ext == ".woff2") return "font/woff2";
  if (ext == ".ttf") return "font/ttf";
  if (ext == ".txt") return "text/plain; charset=utf-8";
  if (ext == ".wasm") return "application/wasm";

  return "application/octet-stream";
}

std::string JoinPath(const std::string& root, const std::string& rel_no_leading_slash) {
  if (root == "/") return "/" + rel_no_leading_slash;
  if (rel_no_leading_slash.empty()) return root;
  return root + "/" + rel_no_leading_slash;
}

void SendSimpleResponse(int fd, int code, const std::string& reason, const std::string& body,
                        const std::string& content_type = "text/plain; charset=utf-8") {
  std::ostringstream oss;
  oss << "HTTP/1.1 " << code << ' ' << reason << "\r\n"
      << "Content-Type: " << content_type << "\r\n"
      << "Content-Length: " << body.size() << "\r\n"
      << "Connection: close\r\n"
      << "\r\n"
      << body;
  (void)SendAll(fd, oss.str());
}

bool SendFileResponse(int fd, const std::string& file_path, const std::string& content_type) {
  int file_fd = ::open(file_path.c_str(), O_RDONLY);
  if (file_fd < 0) return false;

  struct stat st;
  if (fstat(file_fd, &st) != 0 || !S_ISREG(st.st_mode)) {
    ::close(file_fd);
    return false;
  }

  std::ostringstream oss;
  oss << "HTTP/1.1 200 OK\r\n"
      << "Content-Type: " << content_type << "\r\n"
      << "Content-Length: " << static_cast<long long>(st.st_size) << "\r\n"
      << "Connection: close\r\n"
      << "\r\n";
  if (!SendAll(fd, oss.str())) {
    ::close(file_fd);
    return false;
  }

  char buf[64 * 1024];
  while (true) {
    ssize_t n = ::read(file_fd, buf, sizeof(buf));
    if (n < 0) {
      if (errno == EINTR) continue;
      break;
    }
    if (n == 0) break;
    if (!SendAll(fd, buf, static_cast<std::size_t>(n))) break;
  }

  ::close(file_fd);
  return true;
}

void HandleClient(int client_fd, const Config& cfg) {
  const std::string req = ReadRequestHeaders(client_fd);
  if (req.empty()) return;

  auto line_end = req.find("\r\n");
  if (line_end == std::string::npos) {
    SendSimpleResponse(client_fd, 400, "Bad Request", "Bad Request\n");
    return;
  }

  std::string request_line = req.substr(0, line_end);
  std::istringstream iss(request_line);
  std::string method, target, version;
  iss >> method >> target >> version;
  if (method.empty() || target.empty()) {
    SendSimpleResponse(client_fd, 400, "Bad Request", "Bad Request\n");
    return;
  }

  if (method != "GET") {
    SendSimpleResponse(client_fd, 405, "Method Not Allowed", "Method Not Allowed\n");
    return;
  }

  // Some clients/proxies may send absolute-form URL: GET http://host/path HTTP/1.1
  if (target.rfind("http://", 0) == 0 || target.rfind("https://", 0) == 0) {
    auto path_pos = target.find('/', target.find("://") + 3);
    target = (path_pos == std::string::npos) ? "/" : target.substr(path_pos);
  }

  // Strip query/hash (hash normally isn't sent by browsers, but keep it anyway).
  auto cut = target.find_first_of("?#");
  if (cut != std::string::npos) target = target.substr(0, cut);
  if (target.empty()) target = "/";
  if (target[0] != '/') target = "/" + target;

  auto decoded_opt = UrlDecode(target);
  if (!decoded_opt.has_value()) {
    SendSimpleResponse(client_fd, 400, "Bad Request", "Bad Request\n");
    return;
  }
  std::string decoded = decoded_opt.value();

  if (decoded.find('\0') != std::string::npos || decoded.find('\r') != std::string::npos ||
      decoded.find('\n') != std::string::npos) {
    SendSimpleResponse(client_fd, 400, "Bad Request", "Bad Request\n");
    return;
  }

  // Security: block directory traversal.
  if (decoded.find("..") != std::string::npos) {
    SendSimpleResponse(client_fd, 403, "Forbidden", "Forbidden\n");
    return;
  }

  // Map URL path -> filesystem path.
  std::string rel;
  if (decoded == "/") {
    rel = "index.html";
  } else {
    rel = decoded.substr(1);  // remove leading '/'
  }
  std::string full_path = JoinPath(cfg.root_dir, rel);

  struct stat st;
  if (stat(full_path.c_str(), &st) == 0) {
    if (S_ISDIR(st.st_mode)) {
      SendSimpleResponse(client_fd, 403, "Forbidden", "Forbidden\n");
      return;
    }
    if (!S_ISREG(st.st_mode)) {
      SendSimpleResponse(client_fd, 404, "Not Found", "Not Found\n");
      return;
    }
    if (!SendFileResponse(client_fd, full_path, ContentTypeForPath(full_path))) {
      SendSimpleResponse(client_fd, 500, "Internal Server Error", "Internal Server Error\n");
    }
    return;
  }

  SendSimpleResponse(client_fd, 404, "Not Found", "Not Found\n");
}

struct WorkQueue {
  std::mutex mu;
  std::condition_variable cv;
  std::queue<int> fds;
};

}  // namespace

int main(int argc, char** argv) {
  ::signal(SIGPIPE, SIG_IGN);

  // Ensure SIGINT is handled by the main thread (worker threads inherit the mask).
  sigset_t sigset;
  sigemptyset(&sigset);
  sigaddset(&sigset, SIGINT);
  pthread_sigmask(SIG_BLOCK, &sigset, nullptr);

  struct sigaction sa;
  std::memset(&sa, 0, sizeof(sa));
  sa.sa_handler = SigIntHandler;
  sigemptyset(&sa.sa_mask);
  sa.sa_flags = 0;  // do not SA_RESTART; we want accept() to unblock on SIGINT
  sigaction(SIGINT, &sa, nullptr);

  Config cfg;
  cfg.root_dir = CurrentWorkingDir();
  for (int i = 1; i < argc; ++i) {
    std::string arg = argv[i];
    if (arg == "--help" || arg == "-h") {
      PrintUsage(argv[0]);
      return 0;
    } else {
      std::cerr << "Unknown argument: " << arg << "\n";
      PrintUsage(argv[0]);
      return 2;
    }
  }

  if (cfg.port <= 0 || cfg.port > 65535) {
    std::cerr << "Port out of range: " << cfg.port << "\n";
    return 2;
  }

  cfg.root_dir = TrimTrailingSlashes(cfg.root_dir);
  if (!IsDirectory(cfg.root_dir)) {
    std::cerr << "Root directory not found or not a directory: " << cfg.root_dir << "\n";
    return 2;
  }

  int listen_fd = ::socket(AF_INET, SOCK_STREAM, 0);
  if (listen_fd < 0) {
    std::perror("socket");
    return 1;
  }

  int yes = 1;
  if (setsockopt(listen_fd, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof(yes)) != 0) {
    std::perror("setsockopt(SO_REUSEADDR)");
    ::close(listen_fd);
    return 1;
  }

  sockaddr_in addr;
  std::memset(&addr, 0, sizeof(addr));
  addr.sin_family = AF_INET;
  addr.sin_addr.s_addr = htonl(INADDR_ANY);  // 0.0.0.0
  addr.sin_port = htons(static_cast<uint16_t>(cfg.port));

  if (bind(listen_fd, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) != 0) {
    std::perror("bind");
    ::close(listen_fd);
    return 1;
  }

  if (listen(listen_fd, 128) != 0) {
    std::perror("listen");
    ::close(listen_fd);
    return 1;
  }

  std::string lan_ip = FirstLanIPv4();

  std::cout << "Root: " << cfg.root_dir << "\n";
  std::cout << "Port: " << cfg.port << "\n";
  if (!lan_ip.empty()) {
    std::cout << "Local network (same Wi-Fi): http://" << lan_ip << ":" << cfg.port << "/\n";
  } else {
    std::cout << "Local network (same Wi-Fi): <no non-loopback IPv4 found>\n";
  }
  std::cout << "Public URL (if mapped): https://cznas.dev:" << cfg.port << "\n";
  std::cout << "Press Ctrl+C to stop.\n" << std::flush;

  WorkQueue q;
  const unsigned int hw = std::thread::hardware_concurrency();
  const unsigned int workers = std::max(4u, hw == 0 ? 4u : hw);
  std::vector<std::thread> pool;
  pool.reserve(workers);

  for (unsigned int i = 0; i < workers; ++i) {
    pool.emplace_back([&]() {
      while (true) {
        int client_fd = -1;
        {
          std::unique_lock<std::mutex> lock(q.mu);
          q.cv.wait(lock, [&]() { return !q.fds.empty() || !g_running.load(); });
          if (q.fds.empty()) {
            if (!g_running.load()) break;
            continue;
          }
          client_fd = q.fds.front();
          q.fds.pop();
        }
        HandleClient(client_fd, cfg);
        ::close(client_fd);
      }
    });
  }

  // Main thread will receive SIGINT.
  pthread_sigmask(SIG_UNBLOCK, &sigset, nullptr);

  while (g_running.load()) {
    sockaddr_in client_addr;
    socklen_t client_len = sizeof(client_addr);
    int client_fd = ::accept(listen_fd, reinterpret_cast<sockaddr*>(&client_addr), &client_len);
    if (client_fd < 0) {
      if (errno == EINTR) {
        if (g_sigint) {
          g_running.store(false);
          break;
        }
        continue;
      }
      std::perror("accept");
      continue;
    }

    {
      std::lock_guard<std::mutex> lock(q.mu);
      q.fds.push(client_fd);
    }
    q.cv.notify_one();
  }

  ::close(listen_fd);
  g_running.store(false);
  q.cv.notify_all();

  for (auto& t : pool) t.join();
  return 0;
}
