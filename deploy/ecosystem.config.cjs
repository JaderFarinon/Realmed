module.exports = {
  apps: [{
    name: 'realmed-api',
    cwd: '/qyvia/realmed/current/backend',
    script: 'app.js',
    instances: 1,
    exec_mode: 'fork',
    env: {
      NODE_ENV: 'production',
      REALMED_TRANSFER_V1_PYTHON: process.env.REALMED_TRANSFER_V1_PYTHON || '/qyvia/realmed/shared/transfer-v1-runtime/bin/python',
    },
    out_file: '/qyvia/realmed/logs/api-out.log',
    error_file: '/qyvia/realmed/logs/api-error.log',
    time: true,
    max_memory_restart: '640M',
  }],
}
