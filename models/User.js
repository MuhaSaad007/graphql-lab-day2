const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true },
  password: { type: String, required: true }, // plain text for simplicity
}, { timestamps: true });

module.exports = mongoose.model("User", userSchema);
