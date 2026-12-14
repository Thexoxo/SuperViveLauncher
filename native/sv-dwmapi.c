// dwmapi.dll proxy for SUPERVIVE Revive (Linux / Proton) — DIAGNOSTIC TOOL, not shipped.
//
// It was written to find out why UE4SS crashes the game under Proton ("Dumping failed").
// It waits for the game window, logs the protection of the exe's pages, probes a few locked
// pages, then loads UE4SS and logs any read faults inside the exe image.
//
// What it proved (2026-12-14): the game's .text is encrypted on disk; preloader.dll decrypts a
// page only when the game executes it, and ~67 MB of the 121 MB .text stay PAGE_NOACCESS.
// UE4SS's signature scanner reads those pages and crashes. The first hypothesis — execute-only
// pages (PAGE_EXECUTE) made truly unreadable by CPU protection keys — was refuted: no page is
// PAGE_EXECUTE, so make_text_readable() always finds 0 regions. It is kept as a safety net.
//
// Every dwmapi function is forwarded to the real system dwmapi.dll (trampolines).
// Built without a C runtime: clang --target=x86_64-pc-windows-msvc + lld-link (see build.sh).
typedef unsigned short wchar;
typedef void* HMODULE;
typedef void* HANDLE;
typedef void* HWND;
typedef unsigned long DWORD;
typedef int BOOL;
typedef unsigned long long SIZE_T;
#define WINAPI __stdcall
#define IMPORT __declspec(dllimport)

IMPORT HMODULE WINAPI LoadLibraryW(const wchar*);
IMPORT void* WINAPI GetProcAddress(HMODULE, const char*);
IMPORT DWORD WINAPI GetModuleFileNameW(HMODULE, wchar*, DWORD);
IMPORT unsigned WINAPI GetSystemDirectoryW(wchar*, unsigned);
IMPORT HANDLE WINAPI CreateThread(void*, SIZE_T, DWORD (WINAPI*)(void*), void*, DWORD, DWORD*);
IMPORT BOOL WINAPI CloseHandle(HANDLE);
IMPORT void WINAPI Sleep(DWORD);
IMPORT DWORD WINAPI GetEnvironmentVariableW(const wchar*, wchar*, DWORD);
IMPORT DWORD WINAPI GetCurrentProcessId(void);
IMPORT HWND WINAPI FindWindowExW(HWND, HWND, const wchar*, const wchar*);
IMPORT DWORD WINAPI GetWindowThreadProcessId(HWND, DWORD*);
IMPORT BOOL WINAPI DisableThreadLibraryCalls(HMODULE);
IMPORT HMODULE WINAPI GetModuleHandleW(const wchar*);
IMPORT SIZE_T WINAPI VirtualQuery(const void*, void*, SIZE_T);
IMPORT BOOL WINAPI VirtualProtect(void*, SIZE_T, DWORD, DWORD*);
IMPORT void* WINAPI AddVectoredExceptionHandler(unsigned long, long (WINAPI*)(void*));
IMPORT HANDLE WINAPI CreateFileW(const wchar*, DWORD, DWORD, void*, DWORD, DWORD, HANDLE);
IMPORT BOOL WINAPI WriteFile(HANDLE, const void*, DWORD, DWORD*, void*);

#define PAGE_EXECUTE      0x10
#define PAGE_EXECUTE_READ 0x20
#define MEM_COMMIT        0x1000

typedef struct {                // MEMORY_BASIC_INFORMATION (x64)
  void* BaseAddress; void* AllocationBase; DWORD AllocationProtect; unsigned short PartitionId;
  SIZE_T RegionSize; DWORD State; DWORD Protect; DWORD Type;
} MBI;
typedef struct {                // EXCEPTION_RECORD (x64)
  DWORD Code; DWORD Flags; void* Record; void* Address; DWORD NumberParameters;
  unsigned long long Info[15];
} EXREC;
typedef struct { EXREC* rec; void* ctx; } EXPTRS;

void* real_DwmpDxGetWindowSharedSurface __attribute__((used));
__attribute__((naked)) void sv_DwmpDxGetWindowSharedSurface(void) { __asm__("jmp *real_DwmpDxGetWindowSharedSurface(%rip)"); }
void* real_DwmpDxUpdateWindowSharedSurface __attribute__((used));
__attribute__((naked)) void sv_DwmpDxUpdateWindowSharedSurface(void) { __asm__("jmp *real_DwmpDxUpdateWindowSharedSurface(%rip)"); }
void* real_DwmEnableComposition __attribute__((used));
__attribute__((naked)) void sv_DwmEnableComposition(void) { __asm__("jmp *real_DwmEnableComposition(%rip)"); }
void* real_DllCanUnloadNow __attribute__((used));
__attribute__((naked)) void sv_DllCanUnloadNow(void) { __asm__("jmp *real_DllCanUnloadNow(%rip)"); }
void* real_DllGetClassObject __attribute__((used));
__attribute__((naked)) void sv_DllGetClassObject(void) { __asm__("jmp *real_DllGetClassObject(%rip)"); }
void* real_DwmAttachMilContent __attribute__((used));
__attribute__((naked)) void sv_DwmAttachMilContent(void) { __asm__("jmp *real_DwmAttachMilContent(%rip)"); }
void* real_DwmDefWindowProc __attribute__((used));
__attribute__((naked)) void sv_DwmDefWindowProc(void) { __asm__("jmp *real_DwmDefWindowProc(%rip)"); }
void* real_DwmDetachMilContent __attribute__((used));
__attribute__((naked)) void sv_DwmDetachMilContent(void) { __asm__("jmp *real_DwmDetachMilContent(%rip)"); }
void* real_DwmEnableBlurBehindWindow __attribute__((used));
__attribute__((naked)) void sv_DwmEnableBlurBehindWindow(void) { __asm__("jmp *real_DwmEnableBlurBehindWindow(%rip)"); }
void* real_DwmEnableMMCSS __attribute__((used));
__attribute__((naked)) void sv_DwmEnableMMCSS(void) { __asm__("jmp *real_DwmEnableMMCSS(%rip)"); }
void* real_DwmExtendFrameIntoClientArea __attribute__((used));
__attribute__((naked)) void sv_DwmExtendFrameIntoClientArea(void) { __asm__("jmp *real_DwmExtendFrameIntoClientArea(%rip)"); }
void* real_DwmFlush __attribute__((used));
__attribute__((naked)) void sv_DwmFlush(void) { __asm__("jmp *real_DwmFlush(%rip)"); }
void* real_DwmGetColorizationColor __attribute__((used));
__attribute__((naked)) void sv_DwmGetColorizationColor(void) { __asm__("jmp *real_DwmGetColorizationColor(%rip)"); }
void* real_DwmGetCompositionTimingInfo __attribute__((used));
__attribute__((naked)) void sv_DwmGetCompositionTimingInfo(void) { __asm__("jmp *real_DwmGetCompositionTimingInfo(%rip)"); }
void* real_DwmGetGraphicsStreamClient __attribute__((used));
__attribute__((naked)) void sv_DwmGetGraphicsStreamClient(void) { __asm__("jmp *real_DwmGetGraphicsStreamClient(%rip)"); }
void* real_DwmpGetColorizationParameters __attribute__((used));
__attribute__((naked)) void sv_DwmpGetColorizationParameters(void) { __asm__("jmp *real_DwmpGetColorizationParameters(%rip)"); }
void* real_DwmpDxgiIsThreadDesktopComposited __attribute__((used));
__attribute__((naked)) void sv_DwmpDxgiIsThreadDesktopComposited(void) { __asm__("jmp *real_DwmpDxgiIsThreadDesktopComposited(%rip)"); }
void* real_DwmGetGraphicsStreamTransformHint __attribute__((used));
__attribute__((naked)) void sv_DwmGetGraphicsStreamTransformHint(void) { __asm__("jmp *real_DwmGetGraphicsStreamTransformHint(%rip)"); }
void* real_DwmGetTransportAttributes __attribute__((used));
__attribute__((naked)) void sv_DwmGetTransportAttributes(void) { __asm__("jmp *real_DwmGetTransportAttributes(%rip)"); }
void* real_DwmpSetColorizationParameters __attribute__((used));
__attribute__((naked)) void sv_DwmpSetColorizationParameters(void) { __asm__("jmp *real_DwmpSetColorizationParameters(%rip)"); }
void* real_DwmGetUnmetTabRequirements __attribute__((used));
__attribute__((naked)) void sv_DwmGetUnmetTabRequirements(void) { __asm__("jmp *real_DwmGetUnmetTabRequirements(%rip)"); }
void* real_DwmGetWindowAttribute __attribute__((used));
__attribute__((naked)) void sv_DwmGetWindowAttribute(void) { __asm__("jmp *real_DwmGetWindowAttribute(%rip)"); }
void* real_DwmpRenderFlick __attribute__((used));
__attribute__((naked)) void sv_DwmpRenderFlick(void) { __asm__("jmp *real_DwmpRenderFlick(%rip)"); }
void* real_DwmpAllocateSecurityDescriptor __attribute__((used));
__attribute__((naked)) void sv_DwmpAllocateSecurityDescriptor(void) { __asm__("jmp *real_DwmpAllocateSecurityDescriptor(%rip)"); }
void* real_DwmpFreeSecurityDescriptor __attribute__((used));
__attribute__((naked)) void sv_DwmpFreeSecurityDescriptor(void) { __asm__("jmp *real_DwmpFreeSecurityDescriptor(%rip)"); }
void* real_DwmpEnableDDASupport __attribute__((used));
__attribute__((naked)) void sv_DwmpEnableDDASupport(void) { __asm__("jmp *real_DwmpEnableDDASupport(%rip)"); }
void* real_DwmInvalidateIconicBitmaps __attribute__((used));
__attribute__((naked)) void sv_DwmInvalidateIconicBitmaps(void) { __asm__("jmp *real_DwmInvalidateIconicBitmaps(%rip)"); }
void* real_DwmTetherTextContact __attribute__((used));
__attribute__((naked)) void sv_DwmTetherTextContact(void) { __asm__("jmp *real_DwmTetherTextContact(%rip)"); }
void* real_DwmpUpdateProxyWindowForCapture __attribute__((used));
__attribute__((naked)) void sv_DwmpUpdateProxyWindowForCapture(void) { __asm__("jmp *real_DwmpUpdateProxyWindowForCapture(%rip)"); }
void* real_DwmIsCompositionEnabled __attribute__((used));
__attribute__((naked)) void sv_DwmIsCompositionEnabled(void) { __asm__("jmp *real_DwmIsCompositionEnabled(%rip)"); }
void* real_DwmModifyPreviousDxFrameDuration __attribute__((used));
__attribute__((naked)) void sv_DwmModifyPreviousDxFrameDuration(void) { __asm__("jmp *real_DwmModifyPreviousDxFrameDuration(%rip)"); }
void* real_DwmQueryThumbnailSourceSize __attribute__((used));
__attribute__((naked)) void sv_DwmQueryThumbnailSourceSize(void) { __asm__("jmp *real_DwmQueryThumbnailSourceSize(%rip)"); }
void* real_DwmRegisterThumbnail __attribute__((used));
__attribute__((naked)) void sv_DwmRegisterThumbnail(void) { __asm__("jmp *real_DwmRegisterThumbnail(%rip)"); }
void* real_DwmRenderGesture __attribute__((used));
__attribute__((naked)) void sv_DwmRenderGesture(void) { __asm__("jmp *real_DwmRenderGesture(%rip)"); }
void* real_DwmSetDxFrameDuration __attribute__((used));
__attribute__((naked)) void sv_DwmSetDxFrameDuration(void) { __asm__("jmp *real_DwmSetDxFrameDuration(%rip)"); }
void* real_DwmSetIconicLivePreviewBitmap __attribute__((used));
__attribute__((naked)) void sv_DwmSetIconicLivePreviewBitmap(void) { __asm__("jmp *real_DwmSetIconicLivePreviewBitmap(%rip)"); }
void* real_DwmSetIconicThumbnail __attribute__((used));
__attribute__((naked)) void sv_DwmSetIconicThumbnail(void) { __asm__("jmp *real_DwmSetIconicThumbnail(%rip)"); }
void* real_DwmSetPresentParameters __attribute__((used));
__attribute__((naked)) void sv_DwmSetPresentParameters(void) { __asm__("jmp *real_DwmSetPresentParameters(%rip)"); }
void* real_DwmSetWindowAttribute __attribute__((used));
__attribute__((naked)) void sv_DwmSetWindowAttribute(void) { __asm__("jmp *real_DwmSetWindowAttribute(%rip)"); }
void* real_DwmShowContact __attribute__((used));
__attribute__((naked)) void sv_DwmShowContact(void) { __asm__("jmp *real_DwmShowContact(%rip)"); }
void* real_DwmTetherContact __attribute__((used));
__attribute__((naked)) void sv_DwmTetherContact(void) { __asm__("jmp *real_DwmTetherContact(%rip)"); }
void* real_DwmTransitionOwnedWindow __attribute__((used));
__attribute__((naked)) void sv_DwmTransitionOwnedWindow(void) { __asm__("jmp *real_DwmTransitionOwnedWindow(%rip)"); }
void* real_DwmUnregisterThumbnail __attribute__((used));
__attribute__((naked)) void sv_DwmUnregisterThumbnail(void) { __asm__("jmp *real_DwmUnregisterThumbnail(%rip)"); }
void* real_DwmUpdateThumbnailProperties __attribute__((used));
__attribute__((naked)) void sv_DwmUpdateThumbnailProperties(void) { __asm__("jmp *real_DwmUpdateThumbnailProperties(%rip)"); }

static const struct { const char* name; void** slot; } TABLE[] = {
  { "DwmpDxGetWindowSharedSurface", &real_DwmpDxGetWindowSharedSurface },
  { "DwmpDxUpdateWindowSharedSurface", &real_DwmpDxUpdateWindowSharedSurface },
  { "DwmEnableComposition", &real_DwmEnableComposition },
  { "DllCanUnloadNow", &real_DllCanUnloadNow },
  { "DllGetClassObject", &real_DllGetClassObject },
  { "DwmAttachMilContent", &real_DwmAttachMilContent },
  { "DwmDefWindowProc", &real_DwmDefWindowProc },
  { "DwmDetachMilContent", &real_DwmDetachMilContent },
  { "DwmEnableBlurBehindWindow", &real_DwmEnableBlurBehindWindow },
  { "DwmEnableMMCSS", &real_DwmEnableMMCSS },
  { "DwmExtendFrameIntoClientArea", &real_DwmExtendFrameIntoClientArea },
  { "DwmFlush", &real_DwmFlush },
  { "DwmGetColorizationColor", &real_DwmGetColorizationColor },
  { "DwmGetCompositionTimingInfo", &real_DwmGetCompositionTimingInfo },
  { "DwmGetGraphicsStreamClient", &real_DwmGetGraphicsStreamClient },
  { "DwmpGetColorizationParameters", &real_DwmpGetColorizationParameters },
  { "DwmpDxgiIsThreadDesktopComposited", &real_DwmpDxgiIsThreadDesktopComposited },
  { "DwmGetGraphicsStreamTransformHint", &real_DwmGetGraphicsStreamTransformHint },
  { "DwmGetTransportAttributes", &real_DwmGetTransportAttributes },
  { "DwmpSetColorizationParameters", &real_DwmpSetColorizationParameters },
  { "DwmGetUnmetTabRequirements", &real_DwmGetUnmetTabRequirements },
  { "DwmGetWindowAttribute", &real_DwmGetWindowAttribute },
  { "DwmpRenderFlick", &real_DwmpRenderFlick },
  { "DwmpAllocateSecurityDescriptor", &real_DwmpAllocateSecurityDescriptor },
  { "DwmpFreeSecurityDescriptor", &real_DwmpFreeSecurityDescriptor },
  { "DwmpEnableDDASupport", &real_DwmpEnableDDASupport },
  { "DwmInvalidateIconicBitmaps", &real_DwmInvalidateIconicBitmaps },
  { "DwmTetherTextContact", &real_DwmTetherTextContact },
  { "DwmpUpdateProxyWindowForCapture", &real_DwmpUpdateProxyWindowForCapture },
  { "DwmIsCompositionEnabled", &real_DwmIsCompositionEnabled },
  { "DwmModifyPreviousDxFrameDuration", &real_DwmModifyPreviousDxFrameDuration },
  { "DwmQueryThumbnailSourceSize", &real_DwmQueryThumbnailSourceSize },
  { "DwmRegisterThumbnail", &real_DwmRegisterThumbnail },
  { "DwmRenderGesture", &real_DwmRenderGesture },
  { "DwmSetDxFrameDuration", &real_DwmSetDxFrameDuration },
  { "DwmSetIconicLivePreviewBitmap", &real_DwmSetIconicLivePreviewBitmap },
  { "DwmSetIconicThumbnail", &real_DwmSetIconicThumbnail },
  { "DwmSetPresentParameters", &real_DwmSetPresentParameters },
  { "DwmSetWindowAttribute", &real_DwmSetWindowAttribute },
  { "DwmShowContact", &real_DwmShowContact },
  { "DwmTetherContact", &real_DwmTetherContact },
  { "DwmTransitionOwnedWindow", &real_DwmTransitionOwnedWindow },
  { "DwmUnregisterThumbnail", &real_DwmUnregisterThumbnail },
  { "DwmUpdateThumbnailProperties", &real_DwmUpdateThumbnailProperties }
};

static HMODULE self;
static HANDLE logf = (HANDLE)-1;
static unsigned char *img_lo, *img_hi;   // bounds of the exe image
static volatile long fixed_by_veh;
static unsigned long long samples[64]; static int nsamples;

static void logs(const char* s) {
  if (logf == (HANDLE)-1) return;
  DWORD n = 0, w; while (s[n]) n++;
  WriteFile(logf, s, n, &w, 0);
}
static void logn(unsigned long long v) {
  char b[24]; int i = 23; b[i] = 0;
  do { b[--i] = (char)('0' + v % 10); v /= 10; } while (v);
  logs(b + i);
}
static void logx(unsigned long long v) {
  char b[20]; int i = 19; b[i] = 0;
  do { b[--i] = "0123456789abcdef"[v & 15]; v >>= 4; } while (v);
  logs("0x"); logs(b + i);
}

// Makes every execute-only page of the exe readable. Returns the number of regions.
static void dump_regions(void) {
  unsigned shown = 0;
  for (unsigned char* p = img_lo; p < img_hi && shown < 60;) {
    MBI m;
    if (!VirtualQuery(p, &m, sizeof m) || !m.RegionSize) break;
    logs("  region "); logx((unsigned long long)m.BaseAddress); logs(" size "); logx(m.RegionSize);
    logs(" state "); logx(m.State); logs(" protect "); logx(m.Protect); logs("\r\n");
    shown++;
    p = (unsigned char*)m.BaseAddress + m.RegionSize;
  }
}

static unsigned long long closed_bytes(void) {
  unsigned long long t = 0;
  for (unsigned char* p = img_lo; p < img_hi;) {
    MBI m;
    if (!VirtualQuery(p, &m, sizeof m) || !m.RegionSize) break;
    if (m.State == MEM_COMMIT && (m.Protect & 0xff) == 0x01) t += m.RegionSize;
    p = (unsigned char*)m.BaseAddress + m.RegionSize;
  }
  return t;
}

static unsigned make_text_readable(void) {
  unsigned count = 0;
  for (unsigned char* p = img_lo; p < img_hi;) {
    MBI m;
    if (!VirtualQuery(p, &m, sizeof m) || !m.RegionSize) break;
    if (m.State == MEM_COMMIT && (m.Protect & 0xff) == PAGE_EXECUTE) {
      DWORD old;
      if (VirtualProtect(m.BaseAddress, m.RegionSize, PAGE_EXECUTE_READ | (m.Protect & ~0xffUL), &old)) count++;
    }
    p = (unsigned char*)m.BaseAddress + m.RegionSize;
  }
  return count;
}

// Safety net: a read on an exe page that went back to execute-only.
static long WINAPI on_fault(void* ep) {
  EXREC* r = ((EXPTRS*)ep)->rec;
  if (r->Code != 0xC0000005 || r->NumberParameters < 2 || r->Info[0] != 0) return 0;   // 0 = read
  unsigned char* a = (unsigned char*)r->Info[1];
  if (a < img_lo || a >= img_hi) return 0;
  MBI m;
  if (!VirtualQuery(a, &m, sizeof m)) return 0;
  if (fixed_by_veh < 5) {
    logs("read fault "); logx((unsigned long long)a); logs(" region "); logx((unsigned long long)m.BaseAddress);
    logs(" size "); logx(m.RegionSize); logs(" protect "); logx(m.Protect); logs("\r\n");
  }
  if ((m.Protect & 0xff) != PAGE_EXECUTE) { fixed_by_veh++; return 0; }
  DWORD old;
  if (!VirtualProtect(m.BaseAddress, m.RegionSize, PAGE_EXECUTE_READ, &old)) return 0;
  fixed_by_veh++;
  return -1;   // EXCEPTION_CONTINUE_EXECUTION: the read is retried, the page is readable
}

static unsigned wlen(const wchar* s) { unsigned n = 0; while (s[n]) n++; return n; }
static void wcat(wchar* d, const wchar* s) { unsigned n = wlen(d); while (*s) d[n++] = *s++; d[n] = 0; }

static DWORD env_num(const wchar* name, DWORD def) {
  wchar b[32]; DWORD n = GetEnvironmentVariableW(name, b, 32), v = 0;
  if (n == 0 || n >= 32) return def;
  for (DWORD i = 0; i < n; i++) { if (b[i] < '0' || b[i] > '9') return def; v = v * 10 + (b[i] - '0'); }
  return v;
}

static BOOL game_window_ready(void) {
  DWORD me = GetCurrentProcessId();
  HWND w = 0;
  while ((w = FindWindowExW(0, w, (const wchar*)L"UnrealWindow", 0))) {
    DWORD pid = 0; GetWindowThreadProcessId(w, &pid);
    if (pid == me) return 1;
  }
  return 0;
}

static DWORD WINAPI loader(void* _) {
  (void)_;
  // SV_UE4SS_DELAY_MS: delay after the window appears (default 2 s).
  // SV_UE4SS_DISABLE=1: do not load UE4SS at all (for comparison).
  if (env_num((const wchar*)L"SV_UE4SS_DISABLE", 0) == 1) return 0;
  DWORD extra = env_num((const wchar*)L"SV_UE4SS_DELAY_MS", 2000);
  for (DWORD waited = 0; waited < 180000 && !game_window_ready(); waited += 250) Sleep(250);
  for (DWORD t = 0; t < extra; t += 2000) {
    // no log file yet at this point: keep the measurements for later
    if (nsamples < 64) samples[nsamples++] = closed_bytes();
    Sleep(2000);
  }

  wchar path[1024];
  DWORD n = GetModuleFileNameW(self, path, 1000);
  if (n == 0 || n >= 1000) return 1;
  while (n > 0 && path[n - 1] != '\\' && path[n - 1] != '/') n--;
  path[n] = 0;

  wchar lp[1100]; lp[0] = 0; wcat(lp, path); wcat(lp, (const wchar*)L"ue4ss\\sv-dwmapi.log");
  logf = CreateFileW(lp, 0x40000000, 1, 0, 2, 0x80, 0);
  logs("sv-dwmapi: image exe "); logx((unsigned long long)img_lo); logs(" - "); logx((unsigned long long)img_hi); logs("\r\n");
  {
    // Samples: 3 locked pages. We open them for reading just long enough to copy 16 bytes,
    // then restore the original protection.
    unsigned long long probes[3] = { 0x140001100ULL, 0x140b8a200ULL, 0x1452cd000ULL };
    for (int k = 0; k < 3; k++) {
      unsigned char* q = (unsigned char*)(img_lo + (probes[k] - 0x140000000ULL));
      MBI m; DWORD old, o2;
      if (!VirtualQuery(q, &m, sizeof m)) continue;
      logs("probe "); logx(probes[k]); logs(" protect "); logx(m.Protect); logs(" bytes ");
      if (VirtualProtect(q, 16, 0x02 /*PAGE_READONLY*/, &old)) {
        for (int i = 0; i < 16; i++) { char h[3] = { "0123456789abcdef"[q[i] >> 4], "0123456789abcdef"[q[i] & 15], 0 }; logs(h); }
        VirtualProtect(q, 16, old, &o2);
      } else logs("(VirtualProtect refused)");
      logs("\r\n");
    }
  }
  logs("locked code (KB) every 2 s after the window:");
  for (int i = 0; i < nsamples; i++) { logs(" "); logn(samples[i] / 1024); }
  logs(" / total .text "); logn(0x7649000ULL / 1024); logs("\r\n");
  logs("execute-only pages made readable: "); logn(make_text_readable()); logs("\r\n");

  wcat(path, (const wchar*)L"ue4ss\\UE4SS.dll");
  HMODULE u = LoadLibraryW(path);
  logs(u ? "UE4SS.dll loaded\r\n" : "FAILED to load UE4SS.dll\r\n");
  for (int i = 0; i < 60; i++) {           // one minute of monitoring, then stay quiet
    Sleep(1000);
    unsigned again = make_text_readable();
    if (again || fixed_by_veh) { logs("re-protected fixed: "); logn(again); logs(" / by exception: "); logn(fixed_by_veh); logs("\r\n"); fixed_by_veh = 0; }
  }
  logs("monitoring done\r\n");
  return 0;
}

BOOL WINAPI DllMain(HMODULE h, DWORD reason, void* _) {
  (void)_;
  if (reason != 1) return 1;
  self = h;
  DisableThreadLibraryCalls(h);
  // Bounds of the main exe image (SizeOfImage in the PE header).
  img_lo = (unsigned char*)GetModuleHandleW(0);
  unsigned pe = *(unsigned*)(img_lo + 0x3c);
  img_hi = img_lo + *(unsigned*)(img_lo + pe + 24 + 56);
  AddVectoredExceptionHandler(1, on_fault);
  wchar sys[600];
  unsigned n = GetSystemDirectoryW(sys, 560);
  if (n == 0 || n >= 560) return 0;
  wcat(sys, (const wchar*)L"\\dwmapi.dll");
  HMODULE real = LoadLibraryW(sys);
  if (!real) return 0;
  for (unsigned i = 0; i < sizeof(TABLE) / sizeof(TABLE[0]); i++) *TABLE[i].slot = GetProcAddress(real, TABLE[i].name);
  HANDLE t = CreateThread(0, 0, loader, 0, 0, 0);
  if (t) CloseHandle(t);
  return 1;
}
