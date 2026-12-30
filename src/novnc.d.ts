declare module '@novnc/novnc' {
  export default class RFB extends EventTarget {
    constructor(element: HTMLElement, transport: WebSocket, options: { shared: boolean })
    viewOnly: boolean
    showDotCursor: boolean
    scaleViewport: boolean
    resizeSession: boolean
    disconnect(): void
  }
}
