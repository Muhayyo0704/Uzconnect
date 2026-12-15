/* ================= 1. EMAILJS KALITLARI VA SOZLAMALAR ================= */
const EMAILJS_SERVICE_ID = "service_3jm27ge";
const EMAILJS_TEMPLATE_ID = "template_0igednn";
const EMAILJS_PUBLIC_KEY = "AhN11R_XoKgu1DQdG";

if (window.emailjs) {
  emailjs.init(EMAILJS_PUBLIC_KEY);
}

let generatedOTP = "";
let currentUser = JSON.parse(localStorage.getItem("uzconnect_user")) || null;
let activeChatId = "general";
let localStream = null;

// Boshlang'ich chatlar, guruhlar va kanallar
let chatsData = [
  {
    id: "general",
    title: "Uzconnect Umumiy Chat",
    type: "group",
    avatar: "U",
    status: "1,240 a'zo • Onlayn",
    messages: [
      { sender: "Uzconnect Bot", text: "Xush kelibsiz! Bu yerda guruhlar ochish, jonli efir qilish va story ulashish mumkin 🚀", time: "10:00", incoming: true }
    ]
  },
  {
    id: "uz_news",
    title: "Uzconnect Rasmiy Kanal",
    type: "channel",
    avatar: "📢",
    status: "15.4K obunachi • Kanal",
    subscribers: 15400,
    subscribed: false,
    messages: [
      { sender: "Admin", text: "Yangi 5 kishilik Zoom video-xonalar va 1.5 daqiqalik Story funksiyasi ishga tushdi!", time: "09:30", incoming: true }
    ]
  }
];

// Boshlang'ich Ijtimoiy Lenta postlari
let feedPosts = [
  {
    id: 1,
    author: "Dilshod Karimov",
    avatar: "D",
    text: "Uzconnect platformasida ilk jonli efirimizni sinab ko'rdik, sifati juda zo'r ekan! 🔥",
    likes: 24,
    liked: false,
    subscribed: false,
    time: "15 daqiqa oldin"
  }
];

// Maxsus Uzconnect Emoji va GIFlar
const uzEmojis = ["😀", "😂", "🥰", "😎", "🤩", "🔥", "❤️", "👏", "🚀", "🎉", "💯", "🇺🇿", "✨", "🙌", "🤝", "🎵"];
const uzGifs = [
  { title: "Salom Uzconnect!", code: "👋🇺🇿 [Uzconnect GIF: Salom!]" },
  { title: "Gap yo'q!", code: "🔥👏 [Uzconnect GIF: Zo'r!]" },
  { title: "Kutyapman...", code: "⏳😎 [Uzconnect GIF: Kutyapman]" },
  { title: "Tabriklayman!", code: "🎉🚀 [Uzconnect GIF: Tabrik!]" }
];

/* ================= 2. GMAIL ORQALI KIRISH VA HAQIQIY KOD YUBORISH ================= */
const authScreen = document.getElementById("auth-screen");
const appScreen = document.getElementById("app-screen");
const registerForm = document.getElementById("register-form");
const verifyForm = document.getElementById("verify-form");

if (currentUser) {
  openApp();
}

registerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const firstName = document.getElementById("first-name").value.trim();
  const lastName = document.getElementById("last-name").value.trim();
  const email = document.getElementById("user-email").value.trim();
  const submitBtn = registerForm.querySelector("button[type='submit']");

  if (!email.endsWith("@gmail.com")) {
    alert("Iltimos, faqat @gmail.com manzilini kiriting!");
    return;
  }

  generatedOTP = Math.floor(100000 + Math.random() * 900000).toString();
  sessionStorage.setItem("pending_user", JSON.stringify({ firstName, lastName, email }));

  submitBtn.disabled = true;
  submitBtn.innerHTML = "<span>Kod yuborilmoqda...</span>";

  try {
    if (!window.emailjs) {
      throw new Error("EmailJS kutubxonasi yuklanmagan");
    }

    await emailjs.send(EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, {
      to_email: email,
      to_name: firstName,
      otp_code: generatedOTP
    });

    document.getElementById("display-email").textContent = email;
    registerForm.classList.add("hidden");
    verifyForm.classList.remove("hidden");
  } catch (err) {
    console.error("Email yuborishda xatolik:", err);
    alert("Gmailga kod yuborishda xatolik yuz berdi. Internetni va index.html dagi EmailJS skriptini tekshiring.");
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = '<span>Gmailga kod yuborish</span><i class="ph ph-paper-plane-tilt"></i>';
  }
});

verifyForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const enteredCode = document.getElementById("otp-code").value.trim();

  if (enteredCode === generatedOTP) {
    const pending = JSON.parse(sessionStorage.getItem("pending_user"));
    currentUser = {
      name: `${pending.firstName} ${pending.lastName}`,
      email: pending.email,
      avatar: pending.firstName[0].toUpperCase()
    };
    localStorage.setItem("uzconnect_user", JSON.stringify(currentUser));
    openApp();
  } else {
    alert("Kod noto'g'ri! Gmailingizga kelgan 6 xonali kodni tekshirib qayta kiriting.");
  }
});

document.getElementById("back-to-register").addEventListener("click", () => {
  verifyForm.classList.add("hidden");
  registerForm.classList.remove("hidden");
});

function openApp() {
  authScreen.classList.add("hidden");
  appScreen.classList.remove("hidden");
  document.getElementById("current-user-avatar").textContent = currentUser.avatar;
  renderChatList();
  renderMessages();
  renderFeed();
  renderPicker("emojis");
}

/* ================= 3. NAVIGATSIYA VA BO'LIMLARNI ALMASHTIRISH ================= */
document.querySelectorAll(".nav-btn[data-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");

    const targetTab = btn.getAttribute("data-tab");
    document.querySelectorAll(".tab-content").forEach((tab) => tab.classList.add("hidden"));
    document.getElementById(`tab-${targetTab}`).classList.remove("hidden");
  });
});

document.getElementById("start-live-btn").addEventListener("click", () => {
  document.querySelector('.nav-btn[data-tab="live"]').click();
});

document.getElementById("zoom-room-btn").addEventListener("click", () => {
  document.querySelector('.nav-btn[data-tab="live"]').click();
});

/* ================= 4. CHATLAR, GURUHLAR VA KANALLAR ================= */
function renderChatList(filter = "all", search = "") {
  const listEl = document.getElementById("chat-list");
  listEl.innerHTML = "";

  const filtered = chatsData.filter((chat) => {
    const matchesFilter = filter === "all" || chat.type === filter;
    const matchesSearch = chat.title.toLowerCase().includes(search.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  filtered.forEach((chat) => {
    const lastMsg = chat.messages[chat.messages.length - 1]?.text || "Yangi suhbat";
    const item = document.createElement("div");
    item.className = `chat-item ${chat.id === activeChatId ? "active" : ""}`;
    item.innerHTML = `
      <div class="avatar-circle">${chat.avatar}</div>
      <div class="chat-item-info">
        <h4>${chat.title}</h4>
        <p>${lastMsg}</p>
      </div>
    `;
    item.addEventListener("click", () => {
      activeChatId = chat.id;
      document.getElementById("active-chat-title").textContent = chat.title;
      document.getElementById("active-chat-avatar").textContent = chat.avatar;
      document.getElementById("active-chat-status").textContent = chat.status;
      renderChatList(filter, search);
      renderMessages();
    });
    listEl.appendChild(item);
  });
}

document.getElementById("search-input").addEventListener("input", (e) => {
  const activeFilter = document.querySelector(".filter-chip.active").dataset.filter;
  renderChatList(activeFilter, e.target.value);
});

document.querySelectorAll(".filter-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    document.querySelectorAll(".filter-chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    renderChatList(chip.dataset.filter, document.getElementById("search-input").value);
  });
});

function renderMessages() {
  const area = document.getElementById("messages-area");
  const currentChat = chatsData.find((c) => c.id === activeChatId);
  area.innerHTML = "";

  currentChat.messages.forEach((msg) => {
    const bubble = document.createElement("div");
    bubble.className = `message-bubble ${msg.incoming ? "incoming" : "outgoing"}`;
    bubble.innerHTML = `
      ${msg.incoming ? `<span class="msg-sender">${msg.sender}</span>` : ""}
      <div>${msg.content || msg.text}</div>
      <span class="msg-time">${msg.time}</span>
    `;
    area.appendChild(bubble);
  });
  area.scrollTop = area.scrollHeight;
}

function sendMessage(text, customHtml = null) {
  if (!text && !customHtml) return;
  const currentChat = chatsData.find((c) => c.id === activeChatId);
  const now = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  currentChat.messages.push({
    sender: currentUser.name,
    text: text,
    content: customHtml,
    time: now,
    incoming: false
  });

  renderMessages();
  renderChatList();
}

document.getElementById("send-message-btn").addEventListener("click", () => {
  const input = document.getElementById("message-input");
  sendMessage(input.value.trim());
  input.value = "";
});

document.getElementById("message-input").addEventListener("keypress", (e) => {
  if (e.key === "Enter") {
    document.getElementById("send-message-btn").click();
  }
});

/* ================= 5. EMOJI, UZCONNECT GIF VA 1.5 MINUTLIK VIDEO ================= */
const mediaPicker = document.getElementById("media-picker");
document.getElementById("toggle-picker-btn").addEventListener("click", () => {
  mediaPicker.classList.toggle("hidden");
});

document.querySelectorAll(".picker-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".picker-tab").forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    renderPicker(tab.dataset.picker);
  });
});

function renderPicker(type) {
  const content = document.getElementById("picker-content");
  content.innerHTML = "";
  if (type === "emojis") {
    uzEmojis.forEach((emoji) => {
      const btn = document.createElement("button");
      btn.textContent = emoji;
      btn.style.cssText = "font-size:22px; background:none; border:none; cursor:pointer;";
      btn.onclick = () => {
        document.getElementById("message-input").value += emoji;
      };
      content.appendChild(btn);
    });
  } else {
