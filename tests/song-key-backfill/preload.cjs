// Preloaded into the backfill script's own process by the plain-shell test: fetch is the fake Rock, no
// socket can be opened, and what was written is saved when the process ends.
const net = require('net');
const fs = require('fs');
const { createFakeRock } = require('./fakeRock.cjs');

// The fake services have fixed dates, so the script's clock is moved to their day and runs on from there.
const shift = Number(process.env.FAKE_CLOCK_SHIFT_MS);
const RealDate = Date;
global.Date = class extends RealDate {
  constructor(...args) {
    super(...(args.length ? args : [RealDate.now() + shift]));
  }
  static now() {
    return RealDate.now() + shift;
  }
};

const fake = createFakeRock();
global.fetch = fake.fetch;
net.Socket.prototype.connect = () => {
  throw new Error('No network in this test.');
};
process.on('exit', () => {
  const { writes, versions } = fake.state;
  fs.writeFileSync(process.env.FAKE_ROCK_LOG, JSON.stringify({ writes, versions }));
});
