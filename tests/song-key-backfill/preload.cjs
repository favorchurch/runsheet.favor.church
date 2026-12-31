// Preloaded into the backfill script's own process by the plain-shell test: fetch is the fake Rock, no
// socket can be opened, and what was written is saved when the process ends.
const net = require('net');
const fs = require('fs');
const { createFakeRock } = require('./fakeRock.cjs');

const fake = createFakeRock();
global.fetch = fake.fetch;
net.Socket.prototype.connect = () => {
  throw new Error('No network in this test.');
};
process.on('exit', () => {
  const { writes, versions } = fake.state;
  fs.writeFileSync(process.env.FAKE_ROCK_LOG, JSON.stringify({ writes, versions }));
});
