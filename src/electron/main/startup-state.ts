/** Startup feedback only: never grants authentication or starts model work. */
export class StartupState {
  private services = false;
  private renderer = false;
  private visible: boolean;
  private openedEarly = false;
  private failure: 'core' | 'interface' | null = null;
  private slow = false;

  constructor(
    visible: boolean,
    private readonly changed: () => void,
  ) {
    this.visible = visible;
  }

  get snapshot() {
    const ready = this.services && this.renderer && this.failure === null;
    const status = ready
      ? 'Ready'
      : this.failure === 'core'
        ? 'Desktop services could not start. Quit and restart Vera Cowork.'
        : this.failure === 'interface'
          ? 'The workspace could not load. You can reload the interface or quit.'
          : this.slow
            ? 'Startup is taking longer than expected. You can open the app to see its current status, or quit.'
            : this.services
              ? 'Checking sign-in and preparing your workspace…'
              : 'Loading desktop services…';
    return {
      ready,
      status,
      busy: !ready && this.failure === null,
      showSplash: this.visible && !ready && !this.openedEarly,
      showMain: this.visible && (ready || this.openedEarly),
      canShowMain: this.services && (this.slow || this.failure === 'interface'),
      canReload: this.services && this.failure === 'interface',
    };
  }

  requestVisible() {
    this.visible = true;
    this.changed();
  }
  servicesReady() {
    this.services = true;
    this.changed();
  }
  rendererReady() {
    this.renderer = true;
    if (this.failure === 'interface') this.failure = null;
    this.changed();
  }
  failed(kind: 'core' | 'interface') {
    this.failure = kind;
    this.changed();
  }
  tookTooLong() {
    this.slow = true;
    this.changed();
  }
  openApp() {
    if (!this.snapshot.canShowMain) return;
    this.openedEarly = true;
    this.changed();
  }
  retryInterface() {
    if (!this.snapshot.canReload) return false;
    this.failure = null;
    this.renderer = false;
    this.slow = false;
    this.changed();
    return true;
  }
}

export function isStartupSender(
  sender: unknown,
  frame: unknown,
  contents: { mainFrame: unknown } | null,
): boolean {
  return (
    contents !== null &&
    frame !== null &&
    frame !== undefined &&
    sender === contents &&
    frame === contents.mainFrame
  );
}
