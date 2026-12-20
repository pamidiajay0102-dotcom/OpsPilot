const mongoose = require('mongoose');

// A reusable canned reply. The body may contain placeholders such as {{customer_name}} that are filled in
// from a ticket when the template is rendered (see services/templateService.js).
const responseTemplateSchema = new mongoose.Schema({
  name: { type: String, required: [true, 'name is required'], trim: true, maxlength: 100 },
  body: { type: String, required: [true, 'body is required'], trim: true, maxlength: 5000 },
  category: { type: String, trim: true, maxlength: 50, default: '' },
  // Inactive templates stay in the database but are hidden from "pick a template" lists and cannot be rendered.
  isActive: { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
});

// Names are unique ignoring case ("Refund" and "refund" are the same template). Strength 2 = case-insensitive.
responseTemplateSchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
responseTemplateSchema.index({ category: 1, isActive: 1 });

module.exports = mongoose.model('ResponseTemplate', responseTemplateSchema);
