// Honor the same explicit environment file as db.js (including isolated verification databases).
require('dotenv').config({ ...(process.env.DOTENV_CONFIG_PATH ? { path: require('node:path').resolve(process.env.DOTENV_CONFIG_PATH) } : {}), override: true });

const requiredEnvVars = ['DB_HOST', 'DB_USER', 'DB_PASS', 'DB_NAME', 'DB_PORT'];

requiredEnvVars.forEach((key) => {
  if (process.env[key] === undefined) {
    throw new Error(`Missing required environment variable ${key} for MySQL connection`);
  }
});

module.exports = {
  development: {
    client: 'mysql2',
    connection: {
      host: process.env.DB_HOST,
      user: process.env.DB_USER,
      password: process.env.DB_PASS,
      database: process.env.DB_NAME,
      port: process.env.DB_PORT
    },
    migrations: {
      directory: './migrations'
    },
    seeds: {
      directory: './seeds'
    }
  }
};
