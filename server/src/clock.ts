// One clock for the whole server, passed in rather than read, so tests of expiry, reminders and the record's times
// set the time they need.
export type Clock = () => Date;
export const systemClock: Clock = () => new Date();
