let token = localStorage.getItem('uzc_token') || '';
let me = null;
let socket = null;
let chats = [];
let allUsers = [];
let friendIds = [];
let activeChatId = null;
let chatFilter = 'all';
let stories = [];
let currentEffect = 'clear';
let mirrorEnabled = false;
let mediaRecorder = null;
let voiceChunks = [];
let isRecordingVoice = false;
let circleRecorder = null;
let circleChunks = [];
let circleTimer = null;
let camStream = null;
let rafId = null;
let peerConnection = null;
let callPeerId = null;
let liveHostId = null;
let isLiveHost = false;
let livePeerMap = {};
let micMuted = false;

const EMOJIS = ['😀','😂','😍','🔥','👍','❤️','🎉','🇺🇿','👏','😎','🤩','💯','🙏','😢','😡','🥳'];
const GIF_LIST = [
  'https://media.giphy.com/media/v1.Y2lkPTc5MGI3NjExN2Q5eG1wN3B6b3Z4cG5wN3B6b3Z4cG5wN3B6b3Z4cG5w/3o7abB06u9bNzA8lu8/giphy.gif',
  'https://media.giphy.com/media/l0MYt5jPR6QX5pnqM/giphy.gif'
];

function switchAuthTab(tab) {
  document.getElementById('tabLogin').classList.toggle('active', tab === 'login');
  document.getElementById('tabRegister').classList.toggle('active', tab === 'register');
  document.getElementById('loginForm').classList.toggle('hidden', tab !== 'login');
  document.getElementById('registerForm').classList.toggle('hidden', tab !== 'register');
  document.getElementById('authError').textContent = '';
}

async function handleLogin(e) {
  e.preventDefault();
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      identifier: document.getElementById('loginIdentifier').value,
      password: document.getElementById('loginPassword').value
    })
  });
  const data = await res.json();
  if (!res.ok) return (document.getElementById('authError').textContent = data.error || 'Xato');
  afterAuth(data);
}

async function handleRegister(e) {
  e.preventDefault();
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: document.getElementById('regName').value,
      username: document.getElementById('regUsername').value,
      phone: document.getElementById('regPhone').value,
      password: document.getElementById('regPassword').value
    })
  });
  const data = await res.json();
  if (!res.ok) return (document.getElementById('authError').textContent = data.error || 'Xato');
  afterAuth(data);
}

function afterAuth(data) {
  token = data.token;
  me = data.user;
  localStorage.setItem('uzc_token', token);
  mirrorEnabled = !!(me.settings && me.settings.mirrorCamera);
  document.getElementById('authScreen').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
  initSocket();
  refreshAll();
}

function logout() {
  localStorage.removeItem('uzc_token');
  location.reload();
}

function authHeaders() {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

function initSocket() {
  if (socket) socket.disconnect();
  socket = io();
  socket.emit('auth', token);

  socket.on('message:new', (msg) => {
    if (msg.chatId === activeChatId) appendMessage(msg);
    loadChats();
  });

  socket.on('message:deleted', ({ id, chatId, scope }) => {
    if (chatId === activeChatId && scope === 'everyone') {
      const el = document.getElementById(`msg_${id}`);
      if (el) el.remove();
    }
    loadChats();
  });

  socket.on('chat:created', () => loadChats());
  socket.on('chat:updated', () => loadChats());
  socket.on('story:new', () => loadStories());
  socket.on('story:viewed', ({ storyId, viewersInfo }) => {
    const box = document.getElementById('storyViewersList');
    if (box && box.dataset.storyId === storyId) {
      renderViewers(viewersInfo);
    }
  });

  socket.on('live:started', (info) => renderLiveBanner(info));
  socket.on('live:stopped', () => { document.getElementById('liveBannerList').innerHTML = ''; });
  socket.on('live:chat', (c) => {
    const div = document.getElementById('liveChatMessages');
    if (div) div.innerHTML += `<div><strong>${esc(c.senderName)}:</strong> ${esc(c.text)}</div>`;
  });

  // WebRTC Call signaling
  socket.on('call:offer', async ({ fromUserId, fromName, offer, callType }) => {
    if (!confirm(`${fromName} (${fromUserId}) ${callType === 'audio' ? 'ovozli' : 'video'} qo‘ng‘iroq qilyapti. Qabul qilasizmi?`)) return;
    callPeerId = fromUserId;
    await startCameraAndCanvas(callType !== 'audio');
    peerConnection = createPeerConnection(fromUserId);
    await peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(answer);
    socket.emit('call:answer', { toUserId: fromUserId, answer });
    openCallModal(`${fromName} bilan aloqa`, false);
  });

  socket.on('call:answer', async ({ answer }) => {
    if (peerConnection) await peerConnection.setRemoteDescription(new RTCSessionDescription(answer));
  });

  socket.on('call:ice', async ({ candidate }) => {
    if (peerConnection && candidate) await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
  });

  socket.on('call:end', () => cleanupCall());
}

async function refreshAll() {
  const meRes = await fetch('/api/me', { headers: { Authorization: `Bearer ${token}` } });
  if (!meRes.ok) return logout();
  me = (await meRes.json()).user;
  mirrorEnabled = !!(me.settings && me.settings.mirrorCamera);
  renderMeStrip();
  await Promise.all([loadChats(), loadStories()]);
  renderEmojiPicker();
}

function renderMeStrip() {
  document.getElementById('meStrip').innerHTML = `
    <div><strong>${esc(me.name)}</strong> <span class="muted">@${esc(me.username)}</span></div>
    <span class="id-chip">${esc(me.id)}</span>
  `;
}

async function loadChats() {
  const res = await fetch('/api/chats', { headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json();
  chats = data.chats || [];
  allUsers = data.users || [];
  friendIds = data.friendIds || [];
  renderChatList();
}

function setChatFilter(f, btn) {
  chatFilter = f;
  document.querySelectorAll('.chat-filter-tabs button').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderChatList();
}

function filterChatsAndUsers() {
  renderChatList();
}

function renderChatList() {
  const q = (document.getElementById('searchInput').value || '').trim().toLowerCase().replace(/^@/, '');
  const list = document.getElementById('chatList');
  const filtered = chats.filter(c => {
    if (chatFilter !== 'all' && c.type !== chatFilter) return false;
    if (!q) return true;
    const peerMatch = c.peer && (c.peer.id.toLowerCase().includes(q) || c.peer.username.includes(q));
    return (c.title || '').toLowerCase().includes(q) || peerMatch;
  });

  let html = filtered.map(c => {
    const badge = c.type === 'channel' ? '<span class="badge-type badge-channel">KANAL</span>' :
                  c.type === 'group' ? '<span class="badge-type badge-group">GURUH</span>' : '';
    const preview = c.lastMessage ? (c.lastMessage.text || `[${c.lastMessage.type}]`) : (c.peer ? `ID: ${c.peer.id}` : 'Yangi');
    return `
      <div class="chat-item ${c.id === activeChatId ? 'active' : ''}" onclick="openChat('${c.id}')">
        <div class="avatar-circle">${esc((c.title || 'U')[0].toUpperCase())}</div>
        <div class="chat-meta">
          <div class="chat-title-row"><span class="chat-title">${esc(c.title)}</span>${badge}</div>
          <div class="chat-preview">${esc(preview)}</div>
        </div>
      </div>
    `;
  }).join('');

  if (q) {
    const extraUsers = allUsers.filter(u => u.id !== me.id && (u.id.toLowerCase().includes(q) || u.username.includes(q) || u.name.toLowerCase().includes(q)));
    if (extraUsers.length) {
      html += `<div class="muted" style="padding:8px 14px;font-weight:700;">Foydalanuvchilar (ID bo‘yicha)</div>`;
      html += extraUsers.map(u => `
        <div class="chat-item" onclick="startPrivateChat('${u.id}')">
          <div class="avatar-circle">${esc(u.name[0].toUpperCase())}</div>
          <div class="chat-meta">
            <div class="chat-title">${esc(u.name)} <span class="id-chip">${esc(u.id)}</span></div>
            <div class="chat-preview">@${esc(u.username)}</div>
          </div>
        </div>
      `).join('');
    }
  }
  list.innerHTML = html || '<div class="muted" style="padding:18px;text-align:center;">Chat topilmadi</div>';
}

async function startPrivateChat(targetId) {
  const res = await fetch('/api/chats/private', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ targetId }) });
  const data = await res.json();
  if (data.chat) {
    await loadChats();
    openChat(data.chat.id);
  }
}

async function openChat(chatId) {
  activeChatId = chatId;
  socket.emit('join:chat', chatId);
  toggleSidebar(false);
  renderChatList();

  const chat = chats.find(c => c.id === chatId);
  if (!chat) return;
  const isAdmin = chat.ownerId === me.id || (chat.admins || []).includes(me.id);

  document.getElementById('chatHeaderInfo').innerHTML = `
    <div class="header-title">${esc(chat.title)} ${chat.peer ? `<span class="id-chip">${esc(chat.peer.id)}</span>` : ''}</div>
    <div class="header-sub">${chat.type === 'channel' ? 'Kanal' : chat.type === 'group' ? `${chat.members.length} a’zo` : `@${esc(chat.peer?.username || '')}`}</div>
  `;

  let actionsHtml = '';
  if (chat.type === 'private' && chat.peer) {
    const isFriend = friendIds.includes(chat.peer.id);
    actionsHtml += `<button class="icon-btn" title="Do‘st" onclick="toggleFriend('${chat.peer.id}')">${isFriend ? '★' : '☆'}</button>`;
    actionsHtml += `<button class="icon-btn" title="Video qo‘ng‘iroq" onclick="startCall('${chat.peer.id}', '${esc(chat.peer.name)}', 'video')">📹</button>`;
    actionsHtml += `<button class="icon-btn" title="Ovozli qo‘ng‘iroq" onclick="startCall('${chat.peer.id}', '${esc(chat.peer.name)}', 'audio')">📞</button>`;
  } else if (isAdmin) {
    actionsHtml += `<button class="icon-btn" title="Admin qo‘shish" onclick="promoteAdminPrompt('${chat.id}')">👑</button>`;
  }
  if (chat.type !== 'channel' || isAdmin) {
    actionsHtml += `<button class="icon-btn" title="Jonli efir" onclick="startLiveStream()">🔴</button>`;
  }
  document.getElementById('chatHeaderActions').innerHTML = actionsHtml;

  const res = await fetch(`/api/chats/${chatId}/messages`, { headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json();
  const area = document.getElementById('messagesArea');
  area.innerHTML = '';
  (data.messages || []).forEach(appendMessage);
  area.scrollTop = area.scrollHeight;
}

function appendMessage(msg) {
  const area = document.getElementById('messagesArea');
  if (document.getElementById(`msg_${msg.id}`)) return;
  const mine = msg.senderId === me.id;
  const chat = chats.find(c => c.id === msg.chatId);
  const isAdmin = chat && (chat.ownerId === me.id || (chat.admins || []).includes(me.id));

  let body = '';
  if (msg.type === 'image') body = `<img src="${esc(msg.mediaUrl)}" alt="rasm" />`;
  else if (msg.type === 'gif') body = `<img src="${esc(msg.mediaUrl)}" alt="gif" />`;
  else if (msg.type === 'video') body = `<video src="${esc(msg.mediaUrl)}" controls playsinline></video>`;
  else if (msg.type === 'circle_video') body = `<video src="${esc(msg.mediaUrl)}" class="circle-video-bubble" controls autoplay loop playsinline></video>`;
  else if (msg.type === 'audio') body = `<audio src="${esc(msg.mediaUrl)}" controls></audio>`;
  else if (msg.type === 'location' && msg.location) {
    body = `<div>📍 Lokatsiya: <a href="https://maps.google.com/?q=${msg.location.lat},${msg.location.lng}" target="_blank" style="color:inherit;text-decoration:underline;">Xaritada ochish</a></div>`;
  } else body = `<div>${esc(msg.text || '')}</div>`;

  const delBtns = `
    <div class="msg-actions">
      <button onclick="deleteMsg('${msg.id}', 'me')">Mendan o‘chirish</button>
      ${(mine || isAdmin) ? `<button onclick="deleteMsg('${msg.id}', 'everyone')">Hammadan o‘chirish</button>` : ''}
    </div>
  `;

  const row = document.createElement('div');
  row.id = `msg_${msg.id}`;
  row.className = `msg-row ${mine ? 'mine' : 'other'}`;
  row.innerHTML = `
    ${!mine ? `<div class="msg-sender">${esc(msg.sender?.name || msg.senderId)}</div>` : ''}
    <div class="msg-bubble">${body}${delBtns}</div>
  `;
  area.appendChild(row);
  area.scrollTop = area.scrollHeight;
}

function sendTextMessage() {
  const inp = document.getElementById('msgInput');
  const text = inp.value.trim();
  if (!text || !activeChatId) return;
  socket.emit('message:send', { chatId: activeChatId, type: 'text', text });
  inp.value = '';
}

async function handleFileUpload(e) {
  const file = e.target.files[0];
  if (!file || !activeChatId) return;
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch('/api/upload', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
  const data = await res.json();
  if (!res.ok) return alert(data.error || 'Yuklash xatosi');
  const type = file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'image';
  socket.emit('message:send', { chatId: activeChatId, type, mediaUrl: data.url, text: file.name });
  e.target.value = '';
}

function sendGifPrompt() {
  if (!activeChatId) return;
  const url = GIF_LIST[Math.floor(Math.random() * GIF_LIST.length)];
  socket.emit('message:send', { chatId: activeChatId, type: 'gif', mediaUrl: url });
}

function sendLocation() {
  if (!activeChatId || !navigator.geolocation) return alert('Lokatsiya qo‘llab-quvvatlanmaydi');
  navigator.geolocation.getCurrentPosition(pos => {
    socket.emit('message:send', {
      chatId: activeChatId,
      type: 'location',
      location: { lat: pos.coords.latitude, lng: pos.coords.longitude }
    });
  }, () => alert('GPS ruxsati berilmadi'));
}

async function deleteMsg(msgId, scope) {
  if (scope === 'everyone') {
    await fetch(`/api/messages/${msgId}/delete`, { method: 'POST', headers: authHeaders(), body: JSON.stringify({ scope }) });
  } else {
    await fetch(`/api/messages/${msgId}/delete`, { method: 'POST', headers: authHeaders(), body: JSON.stringify({ scope }) });
    const el = document.getElementById(`msg_${msgId}`);
    if (el) el.remove();
  }
}

// VOICE RECORDING
async function toggleVoiceRecord() {
  if (!activeChatId) return;
  if (!isRecordingVoice) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    voiceChunks = [];
    mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.ondataavailable = e => voiceChunks.push(e.data);
    mediaRecorder.onstop = async () => {
      stream.getTracks().forEach(t => t.stop());
      const blob = new Blob(voiceChunks, { type: 'audio/webm' });
      const fd = new FormData();
      fd.append('file', blob, 'voice.webm');
      const res = await fetch('/api/upload', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
      const data = await res.json();
      if (data.url) socket.emit('message:send', { chatId: activeChatId, type: 'audio', mediaUrl: data.url });
    };
    mediaRecorder.start();
    isRecordingVoice = true;
    document.getElementById('voiceBtn').textContent = '⏹';
  } else {
    mediaRecorder.stop();
    isRecordingVoice = false;
    document.getElementById('voiceBtn').textContent = '🎤';
  }
}

// 20s CIRCLE VIDEO
async function openCircleVideoModal() {
  if (!activeChatId) return alert('Avval chatni tanlang');
  document.getElementById('circleModal').classList.remove('hidden');
  await startCameraAndCanvas(true, 'circleCanvas');
}

function closeCircleModal() {
  if (circleRecorder && circleRecorder.state === 'recording') circleRecorder.stop();
  clearTimeout(circleTimer);
  stopCameraAndCanvas();
  document.getElementById('circleModal').classList.add('hidden');
}

function toggleCircleRecord() {
  const canvas = document.getElementById('circleCanvas');
  const btn = document.getElementById('circleRecBtn');
  if (!circleRecorder || circleRecorder.state !== 'recording') {
    const vStream = canvas.captureStream(30);
    const audioTrack = camStream ? camStream.getAudioTracks()[0] : null;
    if (audioTrack) vStream.addTrack(audioTrack);
    circleChunks = [];
    circleRecorder = new MediaRecorder(vStream, { mimeType: 'video/webm' });
    circleRecorder.ondataavailable = e => circleChunks.push(e.data);
    circleRecorder.onstop = async () => {
      const blob = new Blob(circleChunks, { type: 'video/webm' });
      const fd = new FormData();
      fd.append('file', blob, 'circle20s.webm');
      const res = await fetch('/api/upload', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
      const data = await res.json();
      if (data.url) {
        socket.emit('message:send', { chatId: activeChatId, type: 'circle_video', mediaUrl: data.url, duration: 20 });
      }
      closeCircleModal();
    };
    circleRecorder.start();
    btn.textContent = 'To‘xtatish (max 20s)';
    circleTimer = setTimeout(() => {
      if (circleRecorder && circleRecorder.state === 'recording') circleRecorder.stop();
    }, 20000);
  } else {
    circleRecorder.stop();
    btn.textContent = 'Yozishni boshlash';
  }
}

// STORIES
async function loadStories() {
  const res = await fetch('/api/stories', { headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json();
  stories = data.stories || [];
  const strip = document.getElementById('storiesStrip');
  let html = `
    <div class="story-item" onclick="document.getElementById('createStoryModal').classList.remove('hidden')">
      <div class="story-ring"><div class="story-avatar">＋</div></div>
      <div>Story</div>
    </div>
  `;
  html += stories.map((s, idx) => `
    <div class="story-item" onclick="openStory(${idx})">
      <div class="story-ring ${s.visibility === 'friends' ? 'friends' : ''}"><div class="story-avatar">${esc((s.user?.name || 'U')[0])}</div></div>
      <div>${esc(s.user?.name || s.userId)}</div>
    </div>
  `).join('');
  strip.innerHTML = html;
}

async function publishStory() {
  const file = document.getElementById('storyFileInput').files[0];
  if (!file) return alert('Rasm yoki video tanlang');
  const fd = new FormData();
  fd.append('file', file);
  const up = await fetch('/api/upload', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
  const upData = await up.json();
  const res = await fetch('/api/stories', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      mediaUrl: upData.url,
      mediaType: file.type.startsWith('video/') ? 'video' : 'image',
      caption: document.getElementById('storyCaptionInput').value,
      visibility: document.getElementById('storyVisibility').value,
      effect: document.getElementById('storyEffect').value,
      hasAudio: true
    })
  });
  if (res.ok) {
    closeModal('createStoryModal');
    loadStories();
  }
}

async function openStory(idx) {
  const s = stories[idx];
  if (!s) return;
  document.getElementById('storyModal').classList.remove('hidden');
  document.getElementById('storyAuthor').textContent = `${s.user?.name || s.userId} (${s.visibility === 'friends' ? 'Do‘stlar' : 'Butun dunyo'})`;
  const box = document.getElementById('storyMediaBox');
  const filterCss = effectToFilter(s.effect);
  if (s.mediaType === 'video') {
    box.innerHTML = `<video src="${esc(s.mediaUrl)}" controls autoplay playsinline style="filter:${filterCss}"></video>`;
  } else {
    box.innerHTML = `<img src="${esc(s.mediaUrl)}" style="filter:${filterCss}" />`;
  }
  document.getElementById('storyCaption').textContent = s.caption || '';
  const viewersBox = document.getElementById('storyViewersList');
  viewersBox.dataset.storyId = s.id;
  renderViewers(s.viewersInfo || []);

  const res = await fetch(`/api/stories/${s.id}/view`, { method: 'POST', headers: authHeaders() });
  const data = await res.json();
  if (data.viewersInfo) renderViewers(data.viewersInfo);
}

function renderViewers(list) {
  const box = document.getElementById('storyViewersList');
  if (!box) return;
  box.innerHTML = list.length ? list.map(v => `<div>• ${esc(v.user?.name || v.userId)} (${esc(v.user?.id || '')})</div>`).join('') : '<span class="muted">Hali hech kim ko‘rmagan</span>';
}

function closeStoryModal() {
  document.getElementById('storyMediaBox').innerHTML = '';
  document.getElementById('storyModal').classList.add('hidden');
}

// GROUPS & CHANNELS
function openCreateChatModal() {
  const box = document.getElementById('newChatMembers');
  box.innerHTML = allUsers.filter(u => u.id !== me.id).map(u => `
    <label class="check-row"><input type="checkbox" value="${u.id}" /> ${esc(u.name)} (${esc(u.id)})</label>
  `).join('');
  document.getElementById('createChatModal').classList.remove('hidden');
}

async function createGroupOrChannel() {
  const members = Array.from(document.querySelectorAll('#newChatMembers input:checked')).map(i => i.value);
  const res = await fetch('/api/chats/create', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      type: document.getElementById('newChatType').value,
      title: document.getElementById('newChatTitle').value,
      description: document.getElementById('newChatDesc').value,
      members
    })
  });
  if (res.ok) {
    closeModal('createChatModal');
    await loadChats();
  }
}

async function promoteAdminPrompt(chatId) {
  const targetId = prompt('Admin qilmoqchi bo‘lgan foydalanuvchi ID sini kiriting (masalan: UZ-100002):');
  if (!targetId) return;
  await fetch(`/api/chats/${chatId}/admins`, { method: 'POST', headers: authHeaders(), body: JSON.stringify({ targetId: targetId.trim(), action: 'add' }) });
  alert('Admin tayinlandi');
}

async function toggleFriend(targetId) {
  await fetch('/api/friends/toggle', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ targetId }) });
  await loadChats();
  if (activeChatId) openChat(activeChatId);
}

// SETTINGS
function openSettingsModal() {
  document.getElementById('myIdBadge').textContent = `Sizning ID: ${me.id} | @${me.username}`;
  document.getElementById('setName').value = me.name || '';
  document.getElementById('setBio').value = me.bio || '';
  document.getElementById('setMirror').checked = mirrorEnabled;
  document.getElementById('setHd').checked = !!(me.settings && me.settings.hdVideo !== false);
  document.getElementById('setStoryVis').value = (me.settings && me.settings.defaultStoryVisibility) || 'public';
  document.getElementById('settingsModal').classList.remove('hidden');
}

async function saveSettings() {
  mirrorEnabled = document.getElementById('setMirror').checked;
  const res = await fetch('/api/me/settings', {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify({
      name: document.getElementById('setName').value,
      bio: document.getElementById('setBio').value,
      settings: {
        mirrorCamera: mirrorEnabled,
        hdVideo: document.getElementById('setHd').checked,
        defaultStoryVisibility: document.getElementById('setStoryVis').value
      }
    })
  });
  if (res.ok) {
    me = (await res.json()).user;
    renderMeStrip();
    closeModal('settingsModal');
  }
}

// CAMERA + EFFECTS + MIRROR FIX
function effectToFilter(eff) {
  if (eff === 'beauty') return 'contrast(1.06) brightness(1.08) saturate(1.15)';
  if (eff === 'snap_glow') return 'contrast(1.15) brightness(1.12) saturate(1.45) hue-rotate(-8deg)';
  if (eff === 'vivid') return 'contrast(1.2) saturate(1.5)';
  return 'contrast(1.08) saturate(1.08)';
}

async function startCameraAndCanvas(withVideo = true, targetCanvasId = 'localProcessedCanvas') {
  camStream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: withVideo ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } : false
  });
  const rawVid = document.getElementById('rawCamVideo');
  rawVid.srcObject = camStream;
  await rawVid.play();

  const canvas = document.getElementById(targetCanvasId);
  const ctx = canvas.getContext('2d');

  const draw = () => {
    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (mirrorEnabled) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.filter = effectToFilter(currentEffect);
    ctx.drawImage(rawVid, 0, 0, canvas.width, canvas.height);
    ctx.restore();

    if (currentEffect === 'snap_glow') {
      ctx.save();
      ctx.strokeStyle = 'rgba(11,135,91,0.75)';
      ctx.lineWidth = 4;
      ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText('UzConnect Snap FX', 18, 30);
      ctx.restore();
    }
    rafId = requestAnimationFrame(draw);
  };
  draw();
}

function stopCameraAndCanvas() {
  if (rafId) cancelAnimationFrame(rafId);
  if (camStream) camStream.getTracks().forEach(t => t.stop());
  camStream = null;
}

function toggleMirror() {
  mirrorEnabled = !mirrorEnabled;
}

function toggleMute() {
  if (!camStream) return;
  micMuted = !micMuted;
  camStream.getAudioTracks().forEach(t => (t.enabled = !micMuted));
}

// WEBRTC CALLS
function createPeerConnection(targetUserId) {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  const canvas = document.getElementById('localProcessedCanvas');
  const outStream = new MediaStream();
  canvas.captureStream(30).getVideoTracks().forEach(t => outStream.addTrack(t));
  if (camStream) camStream.getAudioTracks().forEach(t => outStream.addTrack(t));
  outStream.getTracks().forEach(track => pc.addTrack(track, outStream));

  pc.ontrack = (e) => {
    const rv = document.getElementById('remoteVideo');
    rv.srcObject = e.streams[0];
    rv.muted = false;
    rv.play().catch(() => {});
  };
  pc.onicecandidate = (e) => {
    if (e.candidate) socket.emit('call:ice', { toUserId: targetUserId, candidate: e.candidate });
  };
  return pc;
}

async function startCall(targetUserId, targetName, callType) {
  callPeerId = targetUserId;
  await startCameraAndCanvas(callType !== 'audio');
  peerConnection = createPeerConnection(targetUserId);
  const offer = await peerConnection.createOffer();
  await peerConnection.setLocalDescription(offer);
  socket.emit('call:offer', { toUserId: targetUserId, offer, callType, fromName: me.name });
  openCallModal(`${targetName} bilan qo‘ng‘iroq`, false);
}

// LIVE STREAM
function renderLiveBanner(info) {
  if (info.hostId === me.id) return;
  document.getElementById('liveBannerList').innerHTML = `
    <div class="live-banner" onclick="joinLiveStream('${info.hostId}')">
      <span>🔴 JONLI EFIR: ${esc(info.title)}</span>
      <span>Kirish</span>
    </div>
  `;
}

async function startLiveStream() {
  isLiveHost = true;
  await startCameraAndCanvas(true);
  socket.emit('live:start', { title: `${me.name} efiri`, visibility: 'public', effect: currentEffect });
  socket.on('live:viewer_joined', async ({ viewerSocketId }) => {
    const pc = createPeerConnection(viewerSocketId);
    livePeerMap[viewerSocketId] = pc;
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit('live:offer', { viewerSocketId, offer });
  });
  socket.on('live:answer', async ({ viewerSocketId, answer }) => {
    if (livePeerMap[viewerSocketId]) await livePeerMap[viewerSocketId].setRemoteDescription(new RTCSessionDescription(answer));
  });
  openCallModal('Sizning Jonli Efiringiz (Ovozli)', true);
}

async function joinLiveStream(hostId) {
  liveHostId = hostId;
  isLiveHost = false;
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
  peerConnection = pc;
  pc.ontrack = (e) => {
    const rv = document.getElementById('remoteVideo');
    rv.srcObject = e.streams[0];
    rv.muted = false;
    rv.play().catch(() => {});
  };
  pc.onicecandidate = (e) => {
    if (e.candidate) socket.emit('live:ice', { targetUserId: hostId, candidate: e.candidate });
  };
  socket.emit('live:join', { hostId });
  socket.on('live:offer', async ({ offer }) => {
    await pc.setRemoteDescription(new RTCSessionDescription(offer));
    const ans = await pc.createAnswer();
    await pc.setLocalDescription(ans);
    socket.emit('live:answer', { hostId, answer: ans });
  });
  openCallModal('Jonli Efir (Ovozli)', true);
}

function sendLiveChat() {
  const inp = document.getElementById('liveChatInput');
  const text = inp.value.trim();
  if (!text) return;
  socket.emit('live:chat', { hostId: isLiveHost ? me.id : liveHostId, text, senderName: me.name });
  inp.value = '';
}

function openCallModal(title, isLive) {
  document.getElementById('callTitle').textContent = title;
  document.getElementById('liveChatBox').classList.toggle('hidden', !isLive);
  document.getElementById('callModal').classList.remove('hidden');
}

function endCallOrLive() {
  if (callPeerId) socket.emit('call:end', { toUserId: callPeerId });
  if (isLiveHost) socket.emit('live:stop');
  cleanupCall();
}

function cleanupCall() {
  if (peerConnection) { peerConnection.close(); peerConnection = null; }
  Object.values(livePeerMap).forEach(pc => pc.close());
  livePeerMap = {};
  callPeerId = null;
  liveHostId = null;
  isLiveHost = false;
  stopCameraAndCanvas();
  document.getElementById('callModal').classList.add('hidden');
}

function renderEmojiPicker() {
  const pop = document.getElementById('emojiPopover');
  pop.innerHTML = EMOJIS.map(e => `<button onclick="insertEmoji('${e}')">${e}</button>`).join('');
}
function toggleEmojiPicker() {
  document.getElementById('emojiPopover').classList.toggle('hidden');
}
function insertEmoji(e) {
  const inp = document.getElementById('msgInput');
  inp.value += e;
  inp.focus();
  toggleEmojiPicker();
}
function closeModal(id) { document.getElementById(id).classList.add('hidden'); }
function toggleSidebar(open) { document.getElementById('sidebar').classList.toggle('closed', !open); }
function esc(s) { return String(s || '').replace(/[&<>"']/g, m => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m])); }

// Auto-login if token exists
if (token) {
  fetch('/api/me', { headers: { Authorization: `Bearer ${token}` } })
    .then(r => r.ok ? r.json() : Promise.reject())
    .then(d => afterAuth({ token, user: d.user }))
    .catch(() => localStorage.removeItem('uzc_token'));
}


let videoScope = 'public';
socket_patch_attached = false;

function patchLiveList() {
  if (!socket || socket_patch_attached) return;
  socket_patch_attached = true;
  socket.on('live:active_list', (list) => {
    (list || []).forEach(info => renderLiveBanner(info));
  });
  socket.on('live:ice', async ({ fromSocketId, fromUserId, candidate }) => {
    if (!candidate) return;
    if (isLiveHost && livePeerMap[fromSocketId]) {
      await livePeerMap[fromSocketId].addIceCandidate(new RTCIceCandidate(candidate));
    } else if (peerConnection) {
      await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
    }
  });
}

const _origInitSocket = initSocket;
initSocket = function() {
  _origInitSocket();
  patchLiveList();
};

function openVideosModal() {
  document.getElementById('videosModal').classList.remove('hidden');
  loadVideosFeed();
}

function switchVideoScope(scope) {
  videoScope = scope;
  document.getElementById('vidTabPublic').classList.toggle('active', scope === 'public');
  document.getElementById('vidTabFriends').classList.toggle('active', scope === 'friends');
  loadVideosFeed();
}

async function loadVideosFeed() {
  const res = await fetch(`/api/videos?scope=${videoScope}`, { headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json();
  const list = document.getElementById('videosFeedList');
  const vids = data.videos || [];
  if (!vids.length) {
    list.innerHTML = '<div class="muted" style="text-align:center;padding:20px;">Hali videolar yo‘q</div>';
    return;
  }
  list.innerHTML = vids.map(v => `
    <div style="border:1px solid var(--border);border-radius:16px;padding:12px;background:#fff;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
        <strong>${esc(v.user?.name || v.userId)} <span class="id-chip">${esc(v.user?.id || '')}</span></strong>
        <span class="badge-type ${v.visibility === 'friends' ? 'badge-group' : 'badge-channel'}">${v.visibility === 'friends' ? 'DO‘STLAR' : 'BUTUN DUNYO'}</span>
      </div>
      <div style="font-weight:700;margin-bottom:6px;">${esc(v.title || '')}</div>
      <video src="${esc(v.mediaUrl)}" controls playsinline style="width:100%;max-height:360px;border-radius:12px;background:#000;filter:${effectToFilter(v.effect)}"></video>
      <div style="display:flex;gap:8px;margin-top:8px;">
        <button class="btn-secondary" onclick="likeVideo('${v.id}')">❤ ${v.likesCount || 0}</button>
        <input id="vcmt_${v.id}" type="text" placeholder="Izoh yozish..." style="margin:0;flex:1;" />
        <button class="btn-primary" style="width:auto;" onclick="commentVideo('${v.id}')">Yuborish</button>
      </div>
      <div style="margin-top:8px;font-size:12px;" id="vcmts_${v.id}">
        ${(v.comments || []).map(c => `<div>• <strong>${esc(c.userName)}:</strong> ${esc(c.text)}</div>`).join('')}
      </div>
    </div>
  `).join('');
}

async function publishVideo() {
  const file = document.getElementById('videoFileInput').files[0];
  if (!file) return alert('Video tanlang');
  const fd = new FormData();
  fd.append('file', file);
  const up = await fetch('/api/upload', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
  const upData = await up.json();
  const res = await fetch('/api/videos', {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({
      mediaUrl: upData.url,
      title: document.getElementById('videoTitleInput').value,
      visibility: document.getElementById('videoVisibility').value,
      effect: document.getElementById('videoEffect').value
    })
  });
  if (res.ok) {
    closeModal('uploadVideoModal');
    loadVideosFeed();
  }
}

async function likeVideo(id) {
  await fetch(`/api/videos/${id}/like`, { method: 'POST', headers: authHeaders() });
  loadVideosFeed();
}

async function commentVideo(id) {
  const inp = document.getElementById(`vcmt_${id}`);
  const text = inp.value.trim();
  if (!text) return;
  await fetch(`/api/videos/${id}/comment`, { method: 'POST', headers: authHeaders(), body: JSON.stringify({ text }) });
  inp.value = '';
  loadVideosFeed();
}
