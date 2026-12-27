// `npm run start`: the server under a small supervisor (modules/supervisor.js), so an update can start it again
// with the new code while everyone stays signed in (#1484). `node server.js` still runs the server alone.
require("./modules/supervisor").run();
