// QRP is an exported app on its host: this only gives it a port, as the host does per request.
const { default: app } = await import(process.env.APP_DIR + '/server.js'); app.listen(Number(process.env.PORT), '127.0.0.1');
