<script setup lang="ts">
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  CircleDot,
  Loader2,
  LogOut,
  MessageSquarePlus,
  RefreshCcw,
  Search,
  Send,
  ServerCog,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Wifi,
  WifiOff,
} from '@lucide/vue';
import { computed, nextTick, onMounted, reactive, ref } from 'vue';
import { authenticate, type AuthMode, type AuthSession } from './api';
import {
  bindOpenIMListeners,
  friendlyError,
  getConversationMessages,
  getConversations,
  getDirectConversation,
  getSelfInfo,
  loginOpenIM,
  logoutOpenIM,
  sdkEnums,
  sendTextMessage,
  type ConnectionState,
  type ConversationItem,
  type MessageItem,
  type SelfUserInfo,
} from './openim';

const sessionKey = 'zeno.session';

const authMode = ref<AuthMode>('login');
const authForm = reactive({
  userID: localStorage.getItem('zeno.lastUserID') || 'zeno001',
  nickname: '',
  password: '',
});

const directUserID = ref(localStorage.getItem('zeno.directUserID') || 'zeno002');
const messageDraft = ref('');
const searchQuery = ref('');
const error = ref('');
const syncHint = ref('');
const authBusy = ref(false);
const loadingConversations = ref(false);
const loadingMessages = ref(false);
const sending = ref(false);
const connection = ref<ConnectionState>('idle');
const session = ref<AuthSession | null>(loadStoredSession());
const selfInfo = ref<SelfUserInfo | null>(null);
const conversations = ref<ConversationItem[]>([]);
const selectedConversationID = ref('');
const messages = ref<MessageItem[]>([]);
const messagePane = ref<HTMLElement | null>(null);

const currentUserID = computed(() => session.value?.user.userID || authForm.userID);
const currentNickname = computed(() => selfInfo.value?.nickname || session.value?.user.nickname || currentUserID.value);
const isConnected = computed(() => connection.value === 'connected');
const activeConversation = computed(() =>
  conversations.value.find((item) => item.conversationID === selectedConversationID.value) || null,
);
const filteredConversations = computed(() => {
  const query = searchQuery.value.trim().toLowerCase();
  if (!query) return conversations.value;
  return conversations.value.filter((item) =>
    [item.showName, item.userID, item.groupID, messagePreview(item.latestMsg)]
      .join(' ')
      .toLowerCase()
      .includes(query),
  );
});
const totalUnread = computed(() => conversations.value.reduce((sum, item) => sum + (item.unreadCount || 0), 0));
const connectionMeta = computed(() => {
  const map: Record<ConnectionState, { label: string; tone: string; icon: typeof Wifi }> = {
    idle: { label: '未连接', tone: 'neutral', icon: WifiOff },
    connecting: { label: '连接中', tone: 'pending', icon: Loader2 },
    connected: { label: '已连接', tone: 'success', icon: Wifi },
    failed: { label: '连接失败', tone: 'danger', icon: AlertCircle },
    expired: { label: '登录过期', tone: 'danger', icon: ShieldCheck },
    kicked: { label: '被下线', tone: 'danger', icon: WifiOff },
  };
  return map[connection.value];
});

bindOpenIMListeners({
  onConnection(state, detail) {
    connection.value = state;
    if (detail) error.value = detail;
    if (state === 'connected') {
      error.value = '';
      refreshAfterLogin();
    }
  },
  onMessages(newMessages) {
    const active = activeConversation.value;
    if (!active) return;
    const belongs = newMessages.filter((message) => messageBelongsToConversation(message, active));
    if (belongs.length) {
      mergeMessages(belongs);
      scrollToBottom();
    }
    loadConversations(false);
  },
  onConversations(nextConversations) {
    mergeConversations(nextConversations);
  },
  onSync(detail) {
    syncHint.value = detail;
    window.setTimeout(() => {
      if (syncHint.value === detail) syncHint.value = '';
    }, 2600);
  },
});

onMounted(() => {
  if (session.value) connectIM(session.value);
});

async function submitAuth() {
  error.value = '';
  authBusy.value = true;
  try {
    const nextSession = await authenticate(authMode.value, {
      userID: authForm.userID.trim(),
      password: authForm.password,
      nickname: authForm.nickname.trim(),
    });
    session.value = nextSession;
    localStorage.setItem('zeno.lastUserID', nextSession.user.userID);
    storeSession(nextSession);
    authForm.password = '';
    await connectIM(nextSession);
  } catch (err) {
    error.value = friendlyError(err);
    connection.value = 'failed';
  } finally {
    authBusy.value = false;
  }
}

async function connectIM(nextSession: AuthSession) {
  error.value = '';
  connection.value = 'connecting';
  await loginOpenIM({
    userID: nextSession.user.userID,
    token: nextSession.im.token,
    apiAddr: nextSession.im.apiAddr,
    wsAddr: nextSession.im.wsAddr,
  }).catch((err) => {
    connection.value = 'failed';
    throw err;
  });
}

async function signOut() {
  await logoutOpenIM();
  session.value = null;
  localStorage.removeItem(sessionKey);
  connection.value = 'idle';
  selfInfo.value = null;
  conversations.value = [];
  selectedConversationID.value = '';
  messages.value = [];
}

async function refreshAfterLogin() {
  try {
    selfInfo.value = await getSelfInfo();
    await loadConversations();
  } catch (err) {
    error.value = friendlyError(err);
  }
}

async function loadConversations(showLoading = true) {
  if (!isConnected.value) return;
  loadingConversations.value = showLoading;
  try {
    conversations.value = sortConversations(await getConversations());
    if (!selectedConversationID.value && conversations.value.length) {
      await selectConversation(conversations.value[0]);
    }
  } catch (err) {
    error.value = friendlyError(err);
  } finally {
    loadingConversations.value = false;
  }
}

async function openDirectConversation() {
  if (!directUserID.value.trim()) return;
  error.value = '';
  try {
    localStorage.setItem('zeno.directUserID', directUserID.value.trim());
    const conversation = await getDirectConversation(directUserID.value.trim());
    mergeConversations([conversation]);
    await selectConversation(conversation);
  } catch (err) {
    error.value = friendlyError(err);
  }
}

async function selectConversation(conversation: ConversationItem) {
  selectedConversationID.value = conversation.conversationID;
  loadingMessages.value = true;
  error.value = '';
  try {
    messages.value = sortMessages(await getConversationMessages(conversation.conversationID));
    await scrollToBottom();
  } catch (err) {
    error.value = friendlyError(err);
  } finally {
    loadingMessages.value = false;
  }
}

async function sendMessage() {
  const text = messageDraft.value.trim();
  if (!text || !activeConversation.value) return;
  sending.value = true;
  messageDraft.value = '';
  error.value = '';
  try {
    const message = await sendTextMessage(text, activeConversation.value, directUserID.value.trim());
    mergeMessages([message]);
    await loadConversations(false);
    await scrollToBottom();
  } catch (err) {
    messageDraft.value = text;
    error.value = friendlyError(err);
  } finally {
    sending.value = false;
  }
}

function switchAuthMode(mode: AuthMode) {
  authMode.value = mode;
  error.value = '';
}

function mergeConversations(items: ConversationItem[]) {
  const map = new Map(conversations.value.map((item) => [item.conversationID, item]));
  for (const item of items) map.set(item.conversationID, { ...map.get(item.conversationID), ...item });
  conversations.value = sortConversations([...map.values()]);
}

function mergeMessages(items: MessageItem[]) {
  const map = new Map(messages.value.map((item) => [item.clientMsgID || item.serverMsgID, item]));
  for (const item of items) map.set(item.clientMsgID || item.serverMsgID, item);
  messages.value = sortMessages([...map.values()]);
}

function sortConversations(items: ConversationItem[]) {
  return [...items].sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    return (b.latestMsgSendTime || b.draftTextTime || 0) - (a.latestMsgSendTime || a.draftTextTime || 0);
  });
}

function sortMessages(items: MessageItem[]) {
  return [...items].sort((a, b) => (a.sendTime || a.createTime || 0) - (b.sendTime || b.createTime || 0));
}

async function scrollToBottom() {
  await nextTick();
  if (messagePane.value) messagePane.value.scrollTop = messagePane.value.scrollHeight;
}

function messagePreview(raw: string) {
  if (!raw) return '还没有消息';
  try {
    const parsed = JSON.parse(raw);
    return (
      parsed.textElem?.content ||
      parsed.advancedTextElem?.text ||
      parsed.atTextElem?.text ||
      parsed.content ||
      parsed.text ||
      parsed.description ||
      raw
    );
  } catch {
    return raw;
  }
}

function messageText(message: MessageItem) {
  return (
    message.textElem?.content ||
    message.advancedTextElem?.text ||
    message.atTextElem?.text ||
    message.quoteElem?.text ||
    message.notificationElem?.detail ||
    message.customElem?.description ||
    message.content ||
    '[非文本消息]'
  );
}

function displayTime(value?: number) {
  if (!value) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    month: '2-digit',
    day: '2-digit',
  }).format(value);
}

function isMine(message: MessageItem) {
  return message.sendID === currentUserID.value;
}

function conversationKind(item: ConversationItem | null) {
  if (!item) return '';
  return item.conversationType === sdkEnums.SessionType.Group ? '群聊' : '单聊';
}

function messageBelongsToConversation(message: MessageItem, conversation: ConversationItem) {
  if (conversation.groupID) return message.groupID === conversation.groupID;
  const peerID = conversation.userID || directUserID.value.trim();
  const pair = [message.sendID, message.recvID];
  return pair.includes(peerID) && pair.includes(currentUserID.value);
}

function storeSession(nextSession: AuthSession) {
  localStorage.setItem(sessionKey, JSON.stringify(nextSession));
}

function loadStoredSession() {
  const raw = localStorage.getItem(sessionKey);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthSession;
  } catch {
    localStorage.removeItem(sessionKey);
    return null;
  }
}
</script>

<template>
  <main v-if="!session" class="auth-shell">
    <section class="auth-card">
      <div class="brand-block" aria-label="Zeno">
        <div class="brand-mark"><Sparkles :size="20" /></div>
        <div>
          <h1>Zeno</h1>
          <p>轻量即时通讯</p>
        </div>
      </div>

      <div class="mode-switch" role="tablist" aria-label="登录方式">
        <button type="button" :class="{ active: authMode === 'login' }" @click="switchAuthMode('login')">登录</button>
        <button type="button" :class="{ active: authMode === 'register' }" @click="switchAuthMode('register')">注册</button>
      </div>

      <form class="auth-form" @submit.prevent="submitAuth">
        <label>
          <span>账号</span>
          <input v-model.trim="authForm.userID" autocomplete="username" placeholder="zeno001" />
        </label>
        <label v-if="authMode === 'register'">
          <span>昵称</span>
          <input v-model.trim="authForm.nickname" autocomplete="nickname" placeholder="你的昵称" />
        </label>
        <label>
          <span>密码</span>
          <input v-model="authForm.password" type="password" autocomplete="current-password" placeholder="至少 6 位" />
        </label>
        <button class="primary-action" type="submit" :disabled="authBusy || !authForm.userID || !authForm.password">
          <Loader2 v-if="authBusy" class="spin" :size="17" />
          <UserPlus v-else-if="authMode === 'register'" :size="17" />
          <ArrowRight v-else :size="17" />
          {{ authMode === 'register' ? '创建账号' : '登录 Zeno' }}
        </button>
      </form>

      <p v-if="error" class="error-line"><AlertCircle :size="15" />{{ error }}</p>
    </section>
  </main>

  <main v-else class="shell">
    <aside class="account-panel">
      <section class="brand-block" aria-label="Zeno">
        <div class="brand-mark"><Sparkles :size="20" /></div>
        <div>
          <h1>Zeno</h1>
          <p>轻量即时通讯</p>
        </div>
      </section>

      <section class="connection-strip" :data-tone="connectionMeta.tone">
        <component :is="connectionMeta.icon" :class="{ spin: connection === 'connecting' }" :size="18" />
        <span>{{ connectionMeta.label }}</span>
        <strong v-if="totalUnread">{{ totalUnread }}</strong>
      </section>

      <section class="profile-box">
        <span class="avatar large">{{ currentNickname.slice(0, 1).toUpperCase() }}</span>
        <div>
          <strong>{{ currentNickname }}</strong>
          <small>{{ currentUserID }}</small>
        </div>
      </section>

      <button class="secondary-action" type="button" @click="signOut">
        <LogOut :size="16" />
        退出登录
      </button>

      <p v-if="syncHint" class="sync-hint"><CircleDot :size="14" />{{ syncHint }}</p>
      <p v-if="error" class="error-line"><AlertCircle :size="15" />{{ error }}</p>
    </aside>

    <section class="conversation-panel">
      <header class="panel-header">
        <div>
          <span class="quiet-label">会话</span>
          <h2>{{ conversations.length }} 个对话</h2>
        </div>
        <button class="icon-action" type="button" title="刷新会话" :disabled="loadingConversations || !isConnected" @click="() => loadConversations()">
          <RefreshCcw :class="{ spin: loadingConversations }" :size="17" />
        </button>
      </header>

      <div class="search-box">
        <Search :size="16" />
        <input v-model="searchQuery" placeholder="搜索会话、账号或消息" />
      </div>

      <form class="direct-form" @submit.prevent="openDirectConversation">
        <MessageSquarePlus :size="16" />
        <input v-model.trim="directUserID" placeholder="输入对方账号" :disabled="!isConnected" />
        <button type="submit" :disabled="!isConnected || !directUserID">
          <ArrowRight :size="15" />
        </button>
      </form>

      <div class="conversation-list" aria-live="polite">
        <button
          v-for="conversation in filteredConversations"
          :key="conversation.conversationID"
          class="conversation-item"
          :class="{ active: conversation.conversationID === selectedConversationID }"
          type="button"
          @click="selectConversation(conversation)"
        >
          <span class="avatar">{{ (conversation.showName || conversation.userID || conversation.groupID || '?').slice(0, 1).toUpperCase() }}</span>
          <span class="conversation-copy">
            <strong>{{ conversation.showName || conversation.userID || conversation.groupID || '未命名会话' }}</strong>
            <small>{{ messagePreview(conversation.latestMsg) }}</small>
          </span>
          <span class="conversation-meta">
            <time>{{ displayTime(conversation.latestMsgSendTime) }}</time>
            <b v-if="conversation.unreadCount">{{ conversation.unreadCount }}</b>
          </span>
        </button>

        <div v-if="!filteredConversations.length" class="empty-state">
          <ServerCog :size="26" />
          <strong>{{ isConnected ? '还没有会话' : '正在连接' }}</strong>
          <span>{{ isConnected ? '输入对方账号开启一次单聊。' : '登录后会自动连接消息服务。' }}</span>
        </div>
      </div>
    </section>

    <section class="chat-panel">
      <header class="chat-header">
        <div class="chat-identity">
          <span class="avatar large">{{ (activeConversation?.showName || directUserID || '?').slice(0, 1).toUpperCase() }}</span>
          <div>
            <span class="quiet-label">{{ conversationKind(activeConversation) || '消息' }}</span>
            <h2>{{ activeConversation?.showName || activeConversation?.userID || activeConversation?.groupID || '选择一个会话' }}</h2>
          </div>
        </div>
        <div class="self-pill" v-if="selfInfo">
          <CheckCircle2 :size="15" />
          {{ currentNickname }}
        </div>
      </header>

      <div ref="messagePane" class="message-flow">
        <div v-if="loadingMessages" class="loading-state">
          <Loader2 class="spin" :size="24" />
          <span>正在读取消息</span>
        </div>

        <template v-else-if="messages.length">
          <article v-for="message in messages" :key="message.clientMsgID || message.serverMsgID" class="message-row" :class="{ mine: isMine(message) }">
            <span class="avatar small">{{ (message.senderNickname || message.sendID || '?').slice(0, 1).toUpperCase() }}</span>
            <div class="bubble">
              <div class="bubble-meta">
                <strong>{{ isMine(message) ? '我' : message.senderNickname || message.sendID }}</strong>
                <time>{{ displayTime(message.sendTime || message.createTime) }}</time>
              </div>
              <p>{{ messageText(message) }}</p>
            </div>
          </article>
        </template>

        <div v-else class="empty-state roomy">
          <MessageSquarePlus :size="30" />
          <strong>{{ activeConversation ? '这里还没有消息' : '选择或创建会话' }}</strong>
          <span>{{ activeConversation ? '发送第一条消息。' : '输入对方账号，即可开启一次单聊。' }}</span>
        </div>
      </div>

      <form class="composer" @submit.prevent="sendMessage">
        <textarea
          v-model="messageDraft"
          :disabled="!isConnected || !activeConversation || sending"
          rows="2"
          placeholder="输入消息，Enter 换行，点击发送"
        ></textarea>
        <button class="send-button" type="submit" :disabled="!messageDraft.trim() || !activeConversation || sending">
          <Loader2 v-if="sending" class="spin" :size="18" />
          <Send v-else :size="18" />
          发送
        </button>
      </form>
    </section>
  </main>
</template>
