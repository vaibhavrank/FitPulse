interface PhoneApi {
  registerPhone(token: string): Promise<void>;
  unregisterPhone(token: string): Promise<void>;
}

/** Connects this phone's push address to the user who is signed in. */
export class PhoneRegistration {
  private token: string | null = null;
  private registeredFor: string | null = null;
  private running: Promise<void> | null = null;

  /** @param getToken returns null if this phone cannot or may not receive alerts */
  constructor(
    private readonly api: PhoneApi,
    private readonly getToken: () => Promise<string | null>,
  ) {}

  /** Never fails, because the app works without alerts. Does nothing once it has succeeded. */
  async register(userId: string): Promise<void> {
    if (this.registeredFor === userId) return;
    this.running ??= this.tryRegister(userId).finally(() => {
      this.running = null;
    });
    await this.running;
  }

  /** Call before the session ends. Offline, alerts continue until the next user signs in. */
  async unregister(): Promise<void> {
    await this.running;
    this.registeredFor = null;
    if (this.token) await this.api.unregisterPhone(this.token).catch(() => {});
  }

  private async tryRegister(userId: string) {
    try {
      this.token ??= await this.getToken();
      if (!this.token) return;
      await this.api.registerPhone(this.token);
      this.registeredFor = userId;
    } catch (error) {
      console.warn('Could not register this phone for alerts', error);
    }
  }
}
