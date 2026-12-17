/** Error whose message is safe to show in chat. */
export class UserError extends Error {
  constructor(msg) {
    super(msg);
    this.userMessage = msg;
  }
}
