const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, '..', 'data.json');

const DEFAULT_DB = {
  lastIdNum: 100002,
  users: [],
  chats: [],
  messages: [],
  stories: [],
  friends: []
};

function loadDB() {
  if (!fs.existsSync(DB_PATH)) {
    saveDB(DEFAULT_DB);
    return JSON.parse(JSON.stringify(DEFAULT_DB));
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    return {
      lastIdNum: parsed.lastIdNum || 100002,
      users: Array.isArray(parsed.users) ? parsed.users : [],
      chats: Array.isArray(parsed.chats) ? parsed.chats : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      stories: Array.isArray(parsed.stories) ? parsed.stories : [],
      friends: Array.isArray(parsed.friends) ? parsed.friends : []
    };
  } catch (e) {
    console.error('DB read error, resetting:', e.message);
    return JSON.parse(JSON.stringify(DEFAULT_DB));
  }
}

function saveDB(data) {
  const tmpPath = DB_PATH + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, DB_PATH);
}

module.exports = { loadDB, saveDB };
