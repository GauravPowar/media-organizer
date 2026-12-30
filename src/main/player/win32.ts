import koffi from 'koffi';

const WS_POPUP = 0x80000000;
const WS_CLIPCHILDREN = 0x02000000;
const WS_CLIPSIBLINGS = 0x04000000;
const SS_BLACKRECT = 0x00000004;

const WS_EX_TOOLWINDOW = 0x00000080;
const WS_EX_NOACTIVATE = 0x08000000;

const SW_HIDE = 0;
const SW_SHOWNA = 8;
const SWP_NOACTIVATE = 0x0010;
const SWP_NOMOVE = 0x0002;
const SWP_NOSIZE = 0x0001;
const SWP_NOZORDER = 0x0004;
const SWP_NOOWNERZORDER = 0x0200;
const GWLP_HWNDPARENT = -8;
const GWL_EXSTYLE = -20;
const WS_EX_TOPMOST = 0x00000008;
const HWND_TOPMOST = BigInt(-1);
const HWND_NOTOPMOST = BigInt(-2);

const PointStruct = koffi.struct('WIN32_POINT', {
  x: 'int32',
  y: 'int32',
});

const RectStruct = koffi.struct('WIN32_RECT', {
  left: 'int32',
  top: 'int32',
  right: 'int32',
  bottom: 'int32',
});

const EnumWindowsProc = koffi.proto('bool __stdcall EnumWindowsProc(uintptr hwnd, intptr lParam)');

let win32Bindings: {
  GetClientRect: (
    hwnd: bigint,
    rect: { left: number; top: number; right: number; bottom: number }
  ) => boolean;
  GetWindowRect: (
    hwnd: bigint,
    rect: { left: number; top: number; right: number; bottom: number }
  ) => boolean;
  ClientToScreen: (hwnd: bigint, pt: { x: number; y: number }) => boolean;
  GetCursorPos: (pt: { x: number; y: number }) => boolean;
  CreateWindowExW: (
    exStyle: number,
    className: string,
    windowName: string,
    style: number,
    x: number,
    y: number,
    w: number,
    h: number,
    parent: bigint,
    menu: bigint,
    instance: bigint,
    param: bigint
  ) => bigint;
  ShowWindow: (hwnd: bigint, cmdShow: number) => boolean;
  SetWindowPos: (
    hwnd: bigint,
    insertAfter: bigint,
    x: number,
    y: number,
    cx: number,
    cy: number,
    flags: number
  ) => boolean;
  SetWindowLongPtrW: (hwnd: bigint, nIndex: number, dwNewLong: bigint) => bigint;
  GetWindowLongW: (hwnd: bigint, nIndex: number) => number;
  IsWindowVisible: (hwnd: bigint) => boolean;
  GetAsyncKeyState: (vKey: number) => number;
  DestroyWindow: (hwnd: bigint) => boolean;
  EnumWindows: (cb: unknown, lParam: number) => boolean;
} | null = null;

function getBindings() {
  if (win32Bindings) return win32Bindings;
  const user32 = koffi.load('user32.dll');
  win32Bindings = {
    GetClientRect: user32.func(
      'bool __stdcall GetClientRect(uintptr hWnd, _Out_ WIN32_RECT* lpRect)'
    ),
    GetWindowRect: user32.func(
      'bool __stdcall GetWindowRect(uintptr hWnd, _Out_ WIN32_RECT* lpRect)'
    ),
    ClientToScreen: user32.func(
      'bool __stdcall ClientToScreen(uintptr hWnd, _Inout_ WIN32_POINT* lpPoint)'
    ),
    GetCursorPos: user32.func('bool __stdcall GetCursorPos(_Out_ WIN32_POINT* lpPoint)'),
    CreateWindowExW: user32.func(
      'uintptr __stdcall CreateWindowExW(uint32 dwExStyle, str16 lpClassName, str16 lpWindowName, uint32 dwStyle, int X, int Y, int nWidth, int nHeight, uintptr hWndParent, uintptr hMenu, uintptr hInstance, uintptr lpParam)'
    ),
    ShowWindow: user32.func('bool __stdcall ShowWindow(uintptr hWnd, int nCmdShow)'),
    SetWindowPos: user32.func(
      'bool __stdcall SetWindowPos(uintptr hWnd, intptr hWndInsertAfter, int X, int Y, int cx, int cy, uint32 uFlags)'
    ),
    SetWindowLongPtrW: user32.func(
      'intptr __stdcall SetWindowLongPtrW(uintptr hWnd, int32 nIndex, intptr dwNewLong)'
    ),
    GetWindowLongW: user32.func('int32 __stdcall GetWindowLongW(uintptr hWnd, int32 nIndex)'),
    IsWindowVisible: user32.func('bool __stdcall IsWindowVisible(uintptr hWnd)'),
    GetAsyncKeyState: user32.func('int16 __stdcall GetAsyncKeyState(int32 vKey)'),
    DestroyWindow: user32.func('bool __stdcall DestroyWindow(uintptr hWnd)'),
    EnumWindows: user32.func(
      'bool __stdcall EnumWindows(EnumWindowsProc* lpEnumFunc, intptr lParam)'
    ),
  };
  return win32Bindings;
}

export function extractNativeHwnd(nativeHandleBuffer: Buffer): bigint {
  if (nativeHandleBuffer.length >= 8) {
    return nativeHandleBuffer.readBigUInt64LE(0);
  }
  return BigInt(nativeHandleBuffer.readUInt32LE(0));
}

export function getWin32ClientScreenRect(hwnd: bigint): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  const { GetClientRect, ClientToScreen } = getBindings();
  const rect = { left: 0, top: 0, right: 0, bottom: 0 };
  const pt = { x: 0, y: 0 };
  GetClientRect(hwnd, rect);
  ClientToScreen(hwnd, pt);
  return {
    x: pt.x,
    y: pt.y,
    width: Math.max(1, rect.right - rect.left),
    height: Math.max(1, rect.bottom - rect.top),
  };
}

export function getWindowScreenRect(hwnd: bigint): {
  x: number;
  y: number;
  width: number;
  height: number;
} | null {
  if (!hwnd) return null;
  const { GetWindowRect } = getBindings();
  const rect = { left: 0, top: 0, right: 0, bottom: 0 };
  if (!GetWindowRect(hwnd, rect)) {
    return null;
  }
  return {
    x: rect.left,
    y: rect.top,
    width: Math.max(1, rect.right - rect.left),
    height: Math.max(1, rect.bottom - rect.top),
  };
}

export function getCursorScreenPointPhys(): { x: number; y: number } | null {
  const { GetCursorPos } = getBindings();
  const pt = { x: 0, y: 0 };
  if (!GetCursorPos(pt)) {
    return null;
  }
  return { x: pt.x, y: pt.y };
}

export function moveHwndNoSize(
  hwnd: bigint,
  physX: number,
  physY: number,
  insertAfterHwnd?: bigint
): void {
  if (!hwnd) return;
  const { SetWindowPos } = getBindings();
  const flags =
    SWP_NOSIZE |
    SWP_NOACTIVATE |
    SWP_NOOWNERZORDER |
    (insertAfterHwnd === undefined ? SWP_NOZORDER : 0);
  SetWindowPos(
    hwnd,
    insertAfterHwnd === undefined ? 0n : BigInt.asIntN(64, insertAfterHwnd),
    Math.round(physX),
    Math.round(physY),
    0,
    0,
    flags
  );
}

export function setHwndScreenRect(
  hwnd: bigint,
  physX: number,
  physY: number,
  physWidth: number,
  physHeight: number,
  insertAfterHwnd?: bigint
): void {
  if (!hwnd) return;
  const { SetWindowPos } = getBindings();
  const flags =
    SWP_NOACTIVATE |
    SWP_NOOWNERZORDER |
    (insertAfterHwnd === undefined ? SWP_NOZORDER : 0);
  SetWindowPos(
    hwnd,
    insertAfterHwnd === undefined ? 0n : BigInt.asIntN(64, insertAfterHwnd),
    Math.round(physX),
    Math.round(physY),
    Math.max(1, Math.round(physWidth)),
    Math.max(1, Math.round(physHeight)),
    flags
  );
}

/**
 * Creates an owned WS_POPUP Win32 window strictly for libVLC rendering.
 * Using an owned WS_POPUP instead of WS_CHILD avoids occlusion by Chromium's
 * DirectComposition (Intermediate D3D Window) tree inside BrowserWindow.
 */
export function createVideoHostHwnd(ownerHwnd: bigint): bigint {
  const { CreateWindowExW } = getBindings();
  const rect = getWin32ClientScreenRect(ownerHwnd);
  const videoHwnd = CreateWindowExW(
    WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW,
    'STATIC',
    '',
    (WS_POPUP | WS_CLIPCHILDREN | WS_CLIPSIBLINGS | SS_BLACKRECT) >>> 0,
    rect.x,
    rect.y,
    rect.width,
    rect.height,
    ownerHwnd,
    0n,
    0n,
    0n
  );
  if (!videoHwnd || BigInt(videoHwnd) === 0n) {
    throw new Error('Failed to create Win32 popup window for libVLC video rendering');
  }
  return BigInt(videoHwnd);
}

export function syncVideoHostHwnd(
  videoHwnd: bigint,
  ownerHwnd: bigint,
  insertAfterHwnd: bigint = 0n
): void {
  if (!videoHwnd || !ownerHwnd) return;
  const { SetWindowPos } = getBindings();
  const rect = getWin32ClientScreenRect(ownerHwnd);
  SetWindowPos(
    videoHwnd,
    BigInt.asIntN(64, insertAfterHwnd),
    rect.x,
    rect.y,
    rect.width,
    rect.height,
    SWP_NOACTIVATE | SWP_NOOWNERZORDER
  );
}

export function setVideoHostVisible(videoHwnd: bigint, visible: boolean): void {
  if (!videoHwnd) return;
  const { ShowWindow } = getBindings();
  ShowWindow(videoHwnd, visible ? SW_SHOWNA : SW_HIDE);
}

export function destroyVideoHostHwnd(videoHwnd: bigint): void {
  if (!videoHwnd) return;
  const { DestroyWindow } = getBindings();
  DestroyWindow(videoHwnd);
}

export function setVideoHostOwner(videoHwnd: bigint, ownerHwnd: bigint): void {
  if (!videoHwnd || !ownerHwnd) return;
  const { SetWindowLongPtrW } = getBindings();
  SetWindowLongPtrW(videoHwnd, GWLP_HWNDPARENT, BigInt.asIntN(64, ownerHwnd));
}

export function setVideoHostTopmost(videoHwnd: bigint, topmost: boolean): void {
  if (!videoHwnd) return;
  const { SetWindowPos } = getBindings();
  SetWindowPos(
    videoHwnd,
    topmost ? HWND_TOPMOST : HWND_NOTOPMOST,
    0,
    0,
    0,
    0,
    SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOOWNERZORDER
  );
}

export function isVideoHostTopmost(videoHwnd: bigint): boolean {
  if (!videoHwnd) return false;
  const { GetWindowLongW } = getBindings();
  return (GetWindowLongW(videoHwnd, GWL_EXSTYLE) & WS_EX_TOPMOST) !== 0;
}

export function isVideoHostVisible(videoHwnd: bigint): boolean {
  if (!videoHwnd) return false;
  const { IsWindowVisible } = getBindings();
  return IsWindowVisible(videoHwnd);
}

export function isAnyMouseButtonDown(): boolean {
  const { GetAsyncKeyState } = getBindings();
  return ((GetAsyncKeyState(0x01) & 0x8000) !== 0) || ((GetAsyncKeyState(0x02) & 0x8000) !== 0);
}

export function measureWindowZOrder(targets: Record<string, bigint>): string[] {
  const { EnumWindows } = getBindings();
  const order: string[] = [];
  const cb = koffi.register((hwnd: bigint | number) => {
    const h = BigInt(hwnd);
    for (const [label, target] of Object.entries(targets)) {
      if (h === BigInt(target)) {
        order.push(label);
      }
    }
    return true;
  }, koffi.pointer(EnumWindowsProc));
  try {
    EnumWindows(cb, 0);
  } finally {
    koffi.unregister(cb);
  }
  return order;
}

export { PointStruct, RectStruct };
