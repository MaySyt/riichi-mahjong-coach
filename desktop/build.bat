@echo off
chcp 65001 >nul
setlocal

echo ========================================
echo   日麻教练 - Windows 桌面版打包
echo ========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo [错误] 没有找到 Node.js
    echo.
    echo 请先安装 Node.js：https://nodejs.org/
    echo 下载 LTS 版本，一路「下一步」即可。
    echo.
    pause
    exit /b 1
)

for /f "delims=" %%i in ('node -v') do set NODE_VER=%%i
echo [信息] Node.js 版本：%NODE_VER%
echo.

if not exist "..\app\index.html" (
    echo [错误] 找不到 ..\app\index.html
    echo 请在仓库根目录的 desktop 文件夹里运行本脚本。
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo [1/2] 安装依赖，首次需要几分钟，请耐心等待...
    call npm install
    if errorlevel 1 (
        echo.
        echo [错误] 依赖安装失败。
        echo 如果是网络问题，可以试试国内镜像：
        echo   npm config set registry https://registry.npmmirror.com
        pause
        exit /b 1
    )
) else (
    echo [1/2] 依赖已安装，跳过
)

echo.
echo [2/2] 开始打包...
call npm run build
if errorlevel 1 (
    echo.
    echo [错误] 打包失败，请把上面的报错发出来。
    pause
    exit /b 1
)

echo.
echo ========================================
echo   打包完成！
echo   输出目录：..\dist-desktop
echo ========================================
echo.
explorer "..\dist-desktop"
pause
