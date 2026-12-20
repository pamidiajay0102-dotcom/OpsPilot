/**
 * Global schema plugin applied to every model in the app.
 *
 * - Adds createdAt / updatedAt timestamps unless a schema sets its own option.
 * - Cleans JSON output: `_id` becomes `id`, and `__v` is dropped.
 */
function baseSchemaPlugin(schema) {
  if (schema.options.timestamps === undefined) {
    schema.set('timestamps', true);
  }

  schema.set('toJSON', {
    virtuals: true,
    versionKey: false,
    transform(_doc, ret) {
      ret.id = ret._id;
      delete ret._id;
      return ret;
    },
  });
}

module.exports = baseSchemaPlugin;
