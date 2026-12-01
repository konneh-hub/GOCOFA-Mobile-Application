const cacheVersionKey = 'gocofa:api-cache:version';
const cacheTtlSeconds = 30;
const writeMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function errorMessage(error) {
  return error instanceof Error ? error.message : 'Unknown Redis error';
}

export function cacheResponse() {
  return async (request, response, next) => {
    const redis = request.app.locals.redis;
    const userId = request.auth?.userId;
    if (!redis || request.method !== 'GET' || !userId) return next();

    let key;
    let cached;
    try {
      const version = await redis.get(cacheVersionKey) ?? '0';
      key = `gocofa:api-cache:${version}:${userId}:${request.originalUrl}`;
      cached = await redis.get(key);
    } catch (error) {
      console.error('Unable to read Redis API cache:', errorMessage(error));
      return next();
    }

    if (cached !== null) {
      try {
        const body = JSON.parse(cached);
        response.set('X-Cache', 'HIT');
        return response.json(body);
      } catch (error) {
        console.error('Invalid Redis API cache entry:', errorMessage(error));
        try {
          await redis.del(key);
        } catch (deleteError) {
          console.error('Unable to remove invalid Redis API cache entry:', errorMessage(deleteError));
        }
      }
    }

    response.set('X-Cache', 'MISS');
    const sendJson = response.json.bind(response);
    response.json = (body) => {
      if (response.statusCode < 200 || response.statusCode >= 300) {
        return sendJson(body);
      }
      return redis.set(key, JSON.stringify(body), { EX: cacheTtlSeconds })
        .catch((error) => {
          console.error('Unable to write Redis API cache entry:', errorMessage(error));
        })
        .then(() => sendJson(body));
    };
    return next();
  };
}

export function invalidateCacheOnWrite(request, response, next) {
  const redis = request.app.locals.redis;
  if (!redis || !writeMethods.has(request.method)) return next();

  const sendJson = response.json.bind(response);
  response.json = (body) => {
    if (response.statusCode < 200 || response.statusCode >= 300) return sendJson(body);
    return redis.incr(cacheVersionKey)
      .catch((error) => {
        console.error('Unable to invalidate Redis API cache:', errorMessage(error));
      })
      .then(() => sendJson(body));
  };
  return next();
}
