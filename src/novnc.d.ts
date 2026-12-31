declare module '@novnc/novnc' {
  export default class RFB extends EventTarget {
    constructor(element: HTMLElement, transport: WebSocket, options: { shared: boolean })
    viewOnly: boolean
    showDotCursor: boolean
    scaleViewport: boolean
    resizeSession: boolean
    focus(): void
    sendKey(keysym: number, code: string, down?: boolean): void
    clipboardPasteFrom(text: string): void
    // noVNC 1.7 has no public getter for negotiated UTF-8 support.
    _clipboardServerCapabilitiesFormats?: Record<number, boolean>
    _clipboardServerCapabilitiesActions?: Record<number, boolean>
    _clipboardText?: string | null
    _sock: unknown
    static messages: {
      extendedClipboardCaps(socket: unknown, actions: number[], formats: Record<number, number>): void
    }
    disconnect(): void
  }
}
