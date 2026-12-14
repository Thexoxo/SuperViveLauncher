#!/bin/sh
# Builds native/out/dwmapi.dll (delayed-load UE4SS proxy, diagnostic tool) from Linux, without MinGW.
set -e
cd "$(dirname "$0")"
mkdir -p out
printf 'LIBRARY kernel32.dll\nEXPORTS\n LoadLibraryW\n GetProcAddress\n GetModuleFileNameW\n GetSystemDirectoryW\n CreateThread\n CloseHandle\n Sleep\n GetEnvironmentVariableW\n GetCurrentProcessId\n DisableThreadLibraryCalls\n GetModuleHandleW\n VirtualQuery\n VirtualProtect\n AddVectoredExceptionHandler\n CreateFileW\n WriteFile\n' > out/kernel32.def
printf 'LIBRARY user32.dll\nEXPORTS\n FindWindowExW\n GetWindowThreadProcessId\n' > out/user32.def
llvm-dlltool -m i386:x86-64 -d out/kernel32.def -l out/kernel32.lib
llvm-dlltool -m i386:x86-64 -d out/user32.def -l out/user32.lib
clang --target=x86_64-pc-windows-msvc -O2 -ffreestanding -fno-builtin -fno-stack-protector -mno-stack-arg-probe -Wall -c sv-dwmapi.c -o out/sv-dwmapi.obj
lld-link /nologo /dll /entry:DllMain /nodefaultlib /subsystem:windows /machine:x64 /def:dwmapi.def \
  /out:out/dwmapi.dll out/sv-dwmapi.obj out/kernel32.lib out/user32.lib
ls -la out/dwmapi.dll
