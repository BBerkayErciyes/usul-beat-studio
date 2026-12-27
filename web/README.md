# Web

React, TypeScript and Vite. So far it is one page that shows the backend health.

```
npm ci
npm run dev      # http://127.0.0.1:15173, proxies /actuator/health to the backend
npm run lint
npm test
npm run build
```

`WEB_PORT` and `BACKEND_PORT` come from `../.env`.
