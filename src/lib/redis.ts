import Redis from "ioredis";

const globalForRedis = globalThis as unknown as {
  redis?: Redis;
};

const redisUrl = process.env.REDIS_URL;

export const redis =
  globalForRedis.redis ??
  new Redis(redisUrl ?? "redis://127.0.0.1:6379", {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    enableAutoPipelining: true,
  });

if (process.env.NODE_ENV !== "production") {
  globalForRedis.redis = redis;
}
