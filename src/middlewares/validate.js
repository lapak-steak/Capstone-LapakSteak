const { InvariantError } = require('../exceptions');

function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const target = req[source] ?? {};
    const { value, error } = schema.validate(target, {
      abortEarly: false,
      stripUnknown: true,
      convert: true,
    });

    if (error) {
      const errors = error.details.map((detail) => ({
        field: detail.path.join('.') || source,
        message: detail.message.replaceAll('"', ''),
      }));

      return next(
        new InvariantError('Data permintaan tidak valid', {
          code: 'VALIDATION_ERROR',
          errors,
        }),
      );
    }

    req.validated = {
      ...(req.validated || {}),
      [source]: value,
    };

    if (source === 'query') {
      Object.defineProperty(req, 'query', {
        value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    } else {
      req[source] = value;
    }

    return next();
  };
}

module.exports = {
  validate,
};