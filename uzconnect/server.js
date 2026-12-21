const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');
const { loadDB, saveDB } = require('./src/db');

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'uzconnect_super_secret_2026_v3';

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  maxHttpBufferSize: 100 * 1024 * 1024
});

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const UPLOAD_DIR = path.join(__dirname, 'public', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.bin';
    cb(null, `${Date.now()}-${uuidv4()}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 150 * 1024 * 1024 }
});

function authMiddleware(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Token topilmadi' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (e) {
    return res.status(401).json({ error: 'Token yaroqsiz' });
  }
}

function sanitizeUser(u) {
  if (!u) return null;
  const { passwordHash, ...safe } = u;
  return safe;
}

(function seedIfEmpty() {
  const db = loadDB();
  if (!Array.isArray(db.videos)) db.videos = [];
  if (db.users.length === 0) {
    const pass = bcrypt.hashSync('123456', 10);
    const u1 = {
      id: 'UZ-100001',
      username: 'uzconnect_official',
      name: 'UzConnect Rasmiy',
      phone: '+998900000001',
      bio: 'UzConnect v3.0 rasmiy kanali',
      avatar: '',
      passwordHash: pass,
      settings: {
        theme: 'uz-tri-color',
        mirrorCamera: false,
        hdVideo: true,
        soundEffects: true,
        privacyLastSeen: 'everyone',
        defaultStoryVisibility: 'public',
        defaultVideoVisibility: 'public'
      },
      createdAt: new Date().toISOString()
    };
    const u2 = {
      id: 'UZ-100002',
      username: 'sardor_dev',
      name: 'Sardorbek',
      phone: '+998900000002',
      bio: 'Full-stack dasturchi',
      avatar: '',
      passwordHash: pass,
      settings: {
        theme: 'uz-tri-color',
        mirrorCamera: false,
        hdVideo: true,
        soundEffects: true,
        privacyLastSeen: 'friends',
        defaultStoryVisibility: 'friends',
        defaultVideoVisibility: 'friends'
      },
      createdAt: new Date().toISOString()
    };
    db.users.push(u1, u2);
    db.friends.push({ userId: u1.id, friendId: u2.id }, { userId: u2.id, friendId: u1.id });
    db.chats.push({
      id: 'ch_official',
      type: 'channel',
      title: 'UzConnect Yangiliklar',
      description: 'Rasmiy kanal — faqat adminlar yozadi',
      ownerId: u1.id,
      admins: [u1.id],
      members: [u1.id, u2.id],
      createdAt: new Date().toISOString()
    });
    db.chats.push({
      id: 'grp_uz_club',
      type: 'group',
      title: 'UzConnect Jamoa Guruhi',
      description: 'Ovozli xabarlar, 20s aylana videolar va muhokama',
      ownerId: u2.id,
      admins: [u2.id, u1.id],
      members: [u1.id, u2.id],
      createdAt: new Date().toISOString()
    });
    db.messages.push({
      id: uuidv4(),
      chatId: 'ch_official',
      senderId: u1.id,
      type: 'text',
      text: 'UzConnect v3.0 ishga tushdi! ID raqamlar, guruhlar, kanallar, Stories, 20s aylana videolar, Public/Friends videolar va jonli efir tayyor.',
      createdAt: new Date().toISOString(),
      deletedFor: []
    });
    db.lastIdNum = 100002;
    saveDB(db);
  }
})();

// AUTH
app.post('/api/auth/register', (req, res) => {
  const { name, username, password, phone } = req.body || {};
  if (!name || !username || !password) {
    return res.status(400).json({ error: 'Ism, username va parol majburiy' });
  }
  const cleanUser = String(username).trim().toLowerCase().replace(/^@/, '');
  const db = loadDB();
  if (db.users.some(u => u.username === cleanUser)) {
    return res.status(409).json({ error: 'Bu username allaqachon band' });
  }
  db.lastIdNum += 1;
  const userId = `UZ-${db.lastIdNum}`;
  const newUser = {
    id: userId,
    username: cleanUser,
    name: String(name).trim(),
    phone: phone ? String(phone).trim() : '',
    bio: 'UzConnect foydalanuvchisi',
    avatar: '',
    passwordHash: bcrypt.hashSync(String(password), 10),
    settings: {
      theme: 'uz-tri-color',
      mirrorCamera: false,
      hdVideo: true,
      soundEffects: true,
      privacyLastSeen: 'everyone',
      defaultStoryVisibility: 'public',
      defaultVideoVisibility: 'public'
    },
    createdAt: new Date().toISOString()
  };
  db.users.push(newUser);
  const official = db.chats.find(c => c.id === 'ch_official');
  if (official && !official.members.includes(userId)) official.members.push(userId);
  const club = db.chats.find(c => c.id === 'grp_uz_club');
  if (club && !club.members.includes(userId)) club.members.push(userId);
  saveDB(db);
  const token = jwt.sign({ id: newUser.id, username: newUser.username }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, user: sanitizeUser(newUser) });
});

app.post('/api/auth/login', (req, res) => {
  const { identifier, password } = req.body || {};
  if (!identifier || !password) return res.status(400).json({ error: 'Login va parol kiriting' });
  const clean = String(identifier).trim().toLowerCase().replace(/^@/, '');
  const db = loadDB();
  const user = db.users.find(u => u.username === clean || u.id.toLowerCase() === clean || u.phone === identifier.trim());
  if (!user || !bcrypt.compareSync(String(password), user.passwordHash)) {
    return res.status(401).json({ error: 'Login yoki parol noto‘g‘ri' });
  }
  const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '30d' });
  res.json({ token, user: sanitizeUser(user) });
});

app.get('/api/me', authMiddleware, (req, res) => {
  const db = loadDB();
  const user = db.users.find(u => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });
  res.json({ user: sanitizeUser(user) });
});

app.put('/api/me/settings', authMiddleware, (req, res) => {
  const db = loadDB();
  const user = db.users.find(u => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: 'Topilmadi' });
  const { name, bio, avatar, settings } = req.body || {};
  if (typeof name === 'string' && name.trim()) user.name = name.trim();
  if (typeof bio === 'string') user.bio = bio.trim();
  if (typeof avatar === 'string') user.avatar = avatar;
  if (settings && typeof settings === 'object') {
    user.settings = { ...user.settings, ...settings };
  }
  saveDB(db);
  res.json({ user: sanitizeUser(user) });
});

// FRIENDS
app.post('/api/friends/toggle', authMiddleware, (req, res) => {
  const { targetId } = req.body || {};
  if (!targetId || targetId === req.user.id) return res.status(400).json({ error: 'Noto‘g‘ri ID' });
  const db = loadDB();
  const exists = db.friends.some(f => f.userId === req.user.id && f.friendId === targetId);
  if (exists) {
    db.friends = db.friends.filter(f => !(f.userId === req.user.id && f.friendId === targetId));
  } else {
    db.friends.push({ userId: req.user.id, friendId: targetId });
  }
  saveDB(db);
  res.json({ isFriend: !exists });
});

// UPLOAD
app.post('/api/upload', authMiddleware, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Fayl yuklanmadi' });
  res.json({
    url: `/uploads/${req.file.filename}`,
    filename: req.file.originalname,
    mimetype: req.file.mimetype,
    size: req.file.size
  });
});

// CHATS, GROUPS, CHANNELS
app.get('/api/chats', authMiddleware, (req, res) => {
  const db = loadDB();
  const uid = req.user.id;
  const userMap = Object.fromEntries(db.users.map(u => [u.id, sanitizeUser(u)]));
  const friendIds = db.friends.filter(f => f.userId === uid).map(f => f.friendId);

  const chats = db.chats
    .filter(c => c.members.includes(uid))
    .map(c => {
      const chatMsgs = db.messages.filter(m => m.chatId === c.id && !(m.deletedFor || []).includes(uid) && !m.deletedForEveryone);
      const lastMsg = chatMsgs[chatMsgs.length - 1] || null;
      let title = c.title;
      let avatar = c.avatar || '';
      let peer = null;
      if (c.type === 'private') {
        const otherId = c.members.find(id => id !== uid) || uid;
        peer = userMap[otherId] || null;
        title = peer ? peer.name : 'Shaxsiy chat';
        avatar = peer ? peer.avatar : '';
      }
      return {
        ...c,
        title,
        avatar,
        peer,
        lastMessage: lastMsg,
        membersInfo: c.members.map(id => userMap[id]).filter(Boolean)
      };
    })
    .sort((a, b) => {
      const ta = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : new Date(a.createdAt).getTime();
      const tb = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : new Date(b.createdAt).getTime();
      return tb - ta;
    });

  res.json({ chats, users: Object.values(userMap), friendIds });
});

app.post('/api/chats/private', authMiddleware, (req, res) => {
  const { targetId } = req.body || {};
  const uid = req.user.id;
  const db = loadDB();
  const target = db.users.find(u => u.id === targetId || u.username === String(targetId || '').toLowerCase().replace(/^@/, ''));
  if (!target) return res.status(404).json({ error: 'Foydalanuvchi topilmadi' });
  if (target.id === uid) return res.status(400).json({ error: 'O‘zingizga chat ochib bo‘lmaydi' });

  let chat = db.chats.find(c => c.type === 'private' && c.members.includes(uid) && c.members.includes(target.id));
  if (!chat) {
    chat = {
      id: `priv_${uuidv4().slice(0, 8)}`,
      type: 'private',
      title: '',
      description: '',
      ownerId: uid,
      admins: [uid, target.id],
      members: [uid, target.id],
      createdAt: new Date().toISOString()
    };
    db.chats.push(chat);
    saveDB(db);
  }
  res.json({ chat });
});

app.post('/api/chats/create', authMiddleware, (req, res) => {
  const { type, title, description, members } = req.body || {};
  if (!['group', 'channel'].includes(type)) return res.status(400).json({ error: 'Tur noto‘g‘ri' });
  if (!title || !String(title).trim()) return res.status(400).json({ error: 'Nom kiriting' });

  const db = loadDB();
  const uid = req.user.id;
  const memberSet = new Set([uid, ...(Array.isArray(members) ? members : [])].filter(id => db.users.some(u => u.id === id)));

  const chat = {
    id: `${type === 'channel' ? 'ch' : 'grp'}_${uuidv4().slice(0, 8)}`,
    type,
    title: String(title).trim(),
    description: String(description || '').trim(),
    ownerId: uid,
    admins: [uid],
    members: Array.from(memberSet),
    createdAt: new Date().toISOString()
  };
  db.chats.push(chat);
  saveDB(db);
  io.emit('chat:created', chat);
  res.json({ chat });
});

app.post('/api/chats/:chatId/admins', authMiddleware, (req, res) => {
  const { targetId, action } = req.body || {};
  const db = loadDB();
  const chat = db.chats.find(c => c.id === req.params.chatId);
  if (!chat) return res.status(404).json({ error: 'Chat topilmadi' });
  if (chat.ownerId !== req.user.id && !chat.admins.includes(req.user.id)) {
    return res.status(403).json({ error: 'Sizda admin huquqi yo‘q' });
  }
  if (!chat.members.includes(targetId)) chat.members.push(targetId);
  if (action === 'remove') {
    if (targetId === chat.ownerId) return res.status(400).json({ error: 'Egasi olib tashlanmaydi' });
    chat.admins = chat.admins.filter(id => id !== targetId);
  } else if (!chat.admins.includes(targetId)) {
    chat.admins.push(targetId);
  }
  saveDB(db);
  io.to(chat.id).emit('chat:updated', chat);
  res.json({ chat });
});

// MESSAGES
app.get('/api/chats/:chatId/messages', authMiddleware, (req, res) => {
  const db = loadDB();
  const uid = req.user.id;
  const chat = db.chats.find(c => c.id === req.params.chatId);
  if (!chat || !chat.members.includes(uid)) return res.status(403).json({ error: 'Ruxsat yo‘q' });
  const userMap = Object.fromEntries(db.users.map(u => [u.id, sanitizeUser(u)]));
  const msgs = db.messages
    .filter(m => m.chatId === chat.id && !m.deletedForEveryone && !(m.deletedFor || []).includes(uid))
    .map(m => ({ ...m, sender: userMap[m.senderId] || null }));
  res.json({ messages: msgs });
});

app.post('/api/messages/:msgId/delete', authMiddleware, (req, res) => {
  const { scope } = req.body || {};
  const db = loadDB();
  const msg = db.messages.find(m => m.id === req.params.msgId);
  if (!msg) return res.status(404).json({ error: 'Xabar topilmadi' });
  const chat = db.chats.find(c => c.id === msg.chatId);
  const isAdmin = chat && (chat.ownerId === req.user.id || chat.admins.includes(req.user.id));

  if (scope === 'everyone') {
    if (msg.senderId !== req.user.id && !isAdmin) {
      return res.status(403).json({ error: 'Hamma uchun o‘chirish huquqi yo‘q' });
    }
    msg.deletedForEveryone = true;
    saveDB(db);
    io.to(msg.chatId).emit('message:deleted', { id: msg.id, chatId: msg.chatId, scope: 'everyone' });
  } else {
    msg.deletedFor = Array.from(new Set([...(msg.deletedFor || []), req.user.id]));
    saveDB(db);
    res.json({ ok: true, id: msg.id, scope: 'me' });
  }
});

// STORIES
app.get('/api/stories', authMiddleware, (req, res) => {
  const db = loadDB();
  const uid = req.user.id;
  const now = Date.now();
  const userMap = Object.fromEntries(db.users.map(u => [u.id, sanitizeUser(u)]));
  const friendSet = new Set(db.friends.filter(f => f.userId === uid).map(f => f.friendId));

  const active = db.stories
    .filter(s => new Date(s.expiresAt).getTime() > now)
    .filter(s => s.userId === uid || s.visibility === 'public' || (s.visibility === 'friends' && friendSet.has(s.userId)))
    .map(s => ({
      ...s,
      user: userMap[s.userId] || null,
      viewersInfo: (s.viewers || []).map(v => ({
        user: userMap[v.userId] || { id: v.userId, name: v.userId },
        viewedAt: v.viewedAt
      }))
    }))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  res.json({ stories: active });
});

app.post('/api/stories', authMiddleware, (req, res) => {
  const { mediaUrl, mediaType, caption, visibility, effect, hasAudio } = req.body || {};
  if (!mediaUrl) return res.status(400).json({ error: 'Media URL majburiy' });
  const db = loadDB();
  const story = {
    id: uuidv4(),
    userId: req.user.id,
    mediaUrl,
    mediaType: mediaType || 'video',
    caption: String(caption || '').trim(),
    visibility: visibility === 'friends' ? 'friends' : 'public',
    effect: effect || 'clear',
    hasAudio: hasAudio !== false,
    viewers: [],
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
  };
  db.stories.push(story);
  saveDB(db);
  io.emit('story:new', story);
  res.json({ story });
});

app.post('/api/stories/:id/view', authMiddleware, (req, res) => {
  const db = loadDB();
  const story = db.stories.find(s => s.id === req.params.id);
  if (!story) return res.status(404).json({ error: 'Story topilmadi' });
  story.viewers = story.viewers || [];
  if (!story.viewers.some(v => v.userId === req.user.id)) {
    story.viewers.push({ userId: req.user.id, viewedAt: new Date().toISOString() });
    saveDB(db);
  }
  const userMap = Object.fromEntries(db.users.map(u => [u.id, sanitizeUser(u)]));
  const viewersInfo = story.viewers.map(v => ({
    user: userMap[v.userId] || { id: v.userId, name: v.userId },
    viewedAt: v.viewedAt
  }));
  io.emit('story:viewed', { storyId: story.id, viewersInfo });
  res.json({ viewersInfo });
});

// PUBLIC & FRIENDS VIDEOS FEED
app.get('/api/videos', authMiddleware, (req, res) => {
  const db = loadDB();
  const uid = req.user.id;
  const scope = req.query.scope === 'friends' ? 'friends' : 'public';
  const userMap = Object.fromEntries(db.users.map(u => [u.id, sanitizeUser(u)]));
  const friendSet = new Set(db.friends.filter(f => f.userId === uid).map(f => f.friendId));

  const videos = (db.videos || [])
    .filter(v => {
      if (v.userId === uid) return true;
      if (scope === 'friends') return v.visibility === 'friends' && friendSet.has(v.userId);
      return v.visibility === 'public';
    })
    .map(v => ({
      ...v,
      user: userMap[v.userId] || null,
      likedByMe: (v.likes || []).includes(uid),
      likesCount: (v.likes || []).length
    }))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  res.json({ videos });
});

app.post('/api/videos', authMiddleware, (req, res) => {
  const { mediaUrl, title, visibility, effect } = req.body || {};
  if (!mediaUrl) return res.status(400).json({ error: 'Video URL majburiy' });
  const db = loadDB();
  db.videos = db.videos || [];
  const video = {
    id: uuidv4(),
    userId: req.user.id,
    mediaUrl,
    title: String(title || 'UzConnect Video').trim(),
    visibility: visibility === 'friends' ? 'friends' : 'public',
    effect: effect || 'clear',
    likes: [],
    comments: [],
    createdAt: new Date().toISOString()
  };
  db.videos.push(video);
  saveDB(db);
  io.emit('video:new', video);
  res.json({ video });
});

app.post('/api/videos/:id/like', authMiddleware, (req, res) => {
  const db = loadDB();
  const v = (db.videos || []).find(item => item.id === req.params.id);
  if (!v) return res.status(404).json({ error: 'Video topilmadi' });
  v.likes = v.likes || [];
  const idx = v.likes.indexOf(req.user.id);
  if (idx >= 0) v.likes.splice(idx, 1);
  else v.likes.push(req.user.id);
  saveDB(db);
  res.json({ likesCount: v.likes.length, likedByMe: idx < 0 });
});

app.post('/api/videos/:id/comment', authMiddleware, (req, res) => {
  const { text } = req.body || {};
  if (!text || !String(text).trim()) return res.status(400).json({ error: 'Izoh kiriting' });
  const db = loadDB();
  const v = (db.videos || []).find(item => item.id === req.params.id);
  if (!v) return res.status(404).json({ error: 'Video topilmadi' });
  const user = sanitizeUser(db.users.find(u => u.id === req.user.id));
  v.comments = v.comments || [];
  const c = { id: uuidv4(), userId: req.user.id, userName: user?.name || req.user.id, text: String(text).trim(), createdAt: new Date().toISOString() };
  v.comments.push(c);
  saveDB(db);
  res.json({ comments: v.comments });
});

// SOCKET.IO
const onlineUsers = new Map();
const activeLives = new Map(); // hostId -> info

io.on('connection', (socket) => {
  let currentUserId = null;

  socket.on('auth', (token) => {
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      currentUserId = decoded.id;
      onlineUsers.set(currentUserId, socket.id);
      const db = loadDB();
      db.chats.filter(c => c.members.includes(currentUserId)).forEach(c => socket.join(c.id));
      socket.emit('live:active_list', Array.from(activeLives.values()));
    } catch (e) {
      socket.emit('auth:error');
    }
  });

  socket.on('join:chat', (chatId) => {
    if (currentUserId) socket.join(chatId);
  });

  socket.on('message:send', (payload) => {
    if (!currentUserId || !payload || !payload.chatId) return;
    const db = loadDB();
    const chat = db.chats.find(c => c.id === payload.chatId);
    if (!chat || !chat.members.includes(currentUserId)) return;
    if (chat.type === 'channel' && chat.ownerId !== currentUserId && !chat.admins.includes(currentUserId)) {
      socket.emit('error:msg', 'Kanalga faqat adminlar xabar yozishi mumkin');
      return;
    }
    const msg = {
      id: uuidv4(),
      chatId: chat.id,
      senderId: currentUserId,
      type: payload.type || 'text',
      text: payload.text || '',
      mediaUrl: payload.mediaUrl || '',
      duration: payload.duration || 0,
      location: payload.location || null,
      effect: payload.effect || 'clear',
      createdAt: new Date().toISOString(),
      deletedFor: []
    };
    db.messages.push(msg);
    saveDB(db);
    const sender = sanitizeUser(db.users.find(u => u.id === currentUserId));
    io.to(chat.id).emit('message:new', { ...msg, sender });
  });

  // WebRTC Calls
  socket.on('call:offer', ({ toUserId, offer, callType, fromName }) => {
    const targetSocket = onlineUsers.get(toUserId);
    if (targetSocket) io.to(targetSocket).emit('call:offer', { fromUserId: currentUserId, fromName, offer, callType });
  });
  socket.on('call:answer', ({ toUserId, answer }) => {
    const targetSocket = onlineUsers.get(toUserId);
    if (targetSocket) io.to(targetSocket).emit('call:answer', { fromUserId: currentUserId, answer });
  });
  socket.on('call:ice', ({ toUserId, candidate }) => {
    const targetSocket = onlineUsers.get(toUserId);
    if (targetSocket) io.to(targetSocket).emit('call:ice', { fromUserId: currentUserId, candidate });
  });
  socket.on('call:end', ({ toUserId }) => {
    const targetSocket = onlineUsers.get(toUserId);
    if (targetSocket) io.to(targetSocket).emit('call:end', { fromUserId: currentUserId });
  });

  // Live Stream
  socket.on('live:start', ({ title, visibility, effect }) => {
    if (!currentUserId) return;
    const info = { hostId: currentUserId, hostSocketId: socket.id, title: title || 'UzConnect Jonli Efir', visibility: visibility || 'public', effect: effect || 'clear' };
    activeLives.set(currentUserId, info);
    socket.join(`live_${currentUserId}`);
    io.emit('live:started', info);
  });

  socket.on('live:join', ({ hostId }) => {
    if (!currentUserId) return;
    socket.join(`live_${hostId}`);
    const info = activeLives.get(hostId);
    const hostSocket = info ? info.hostSocketId : onlineUsers.get(hostId);
    if (hostSocket) io.to(hostSocket).emit('live:viewer_joined', { viewerId: currentUserId, viewerSocketId: socket.id });
  });

  socket.on('live:offer', ({ viewerSocketId, offer }) => {
    io.to(viewerSocketId).emit('live:offer', { hostId: currentUserId, offer });
  });
  socket.on('live:answer', ({ hostId, answer }) => {
    const info = activeLives.get(hostId);
    const hostSocket = info ? info.hostSocketId : onlineUsers.get(hostId);
    if (hostSocket) io.to(hostSocket).emit('live:answer', { viewerSocketId: socket.id, answer });
  });
  socket.on('live:ice', ({ targetSocketId, targetUserId, candidate }) => {
    const dest = targetSocketId || (activeLives.get(targetUserId)?.hostSocketId) || onlineUsers.get(targetUserId);
    if (dest) io.to(dest).emit('live:ice', { fromSocketId: socket.id, fromUserId: currentUserId, candidate });
  });
  socket.on('live:chat', ({ hostId, text, senderName }) => {
    io.to(`live_${hostId}`).emit('live:chat', { senderId: currentUserId, senderName, text, at: new Date().toISOString() });
  });
  socket.on('live:stop', () => {
    if (!currentUserId) return;
    activeLives.delete(currentUserId);
    io.emit('live:stopped', { hostId: currentUserId });
  });

  socket.on('disconnect', () => {
    if (currentUserId && onlineUsers.get(currentUserId) === socket.id) {
      onlineUsers.delete(currentUserId);
      if (activeLives.has(currentUserId)) {
        activeLives.delete(currentUserId);
        io.emit('live:stopped', { hostId: currentUserId });
      }
    }
  });
});

server.listen(PORT, () => {
  console.log(`UzConnect v3.0 server running on http://localhost:${PORT}`);
});
