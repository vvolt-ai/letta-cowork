// Keep the readiness decision and the pause of new work synchronous. The
// Windows shell launch is asynchronous and may wait for a user decision.
export class UpdateWorkAdmission {
  private active = 0;
  private reservation?: Promise<void>;

  get resumePending() {
    return this.reservation;
  }

  assertAccepting() {
    if (this.reservation) throw Error('Cowork is opening an update installer.');
  }

  begin(): () => void {
    this.assertAccepting();
    this.active++;
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      this.active--;
    };
  }

  reserve(hasOtherWork: () => boolean): () => void {
    this.assertAccepting();
    if (this.active || hasOtherWork())
      throw Error('Finish active chats and local scheduled runs before installing.');
    const { promise, resolve } = Promise.withResolvers<void>();
    this.reservation = promise;
    return () => {
      if (this.reservation !== promise) return;
      this.reservation = undefined;
      resolve();
    };
  }
}

export const updateWorkAdmission = new UpdateWorkAdmission();
