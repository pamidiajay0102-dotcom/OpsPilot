const mongoose = require('mongoose');

// One document per named sequence. Incrementing with $inc is atomic, so two tickets created at the
// same instant can never receive the same number.
const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
});

const Counter = mongoose.model('Counter', counterSchema);

async function nextSequence(name) {
  const counter = await Counter.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' }
  );
  return counter.seq;
}

module.exports = Counter;
module.exports.nextSequence = nextSequence;
