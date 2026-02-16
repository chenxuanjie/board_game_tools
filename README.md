# board_game_tools

静态文件服务器（C++）+ 前端页面（`index.html` + `main.js`）。

## Docker

构建镜像：

```bash
sudo docker build -t board-game-tools:latest .
```

保存为 tar：

```bash
sudo docker save board-game-tools:latest -o board-game-tools.tar
```

