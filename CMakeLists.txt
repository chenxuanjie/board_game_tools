cmake_minimum_required(VERSION 3.10)

project(board_game_tools LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

find_package(Threads REQUIRED)

add_executable(board_game_tools
  static_server.cpp
)
target_link_libraries(board_game_tools PRIVATE Threads::Threads)
