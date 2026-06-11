import { CbEvents, getSDK, LogLevel, Platform, SessionType, ViewType } from '@openim/wasm-client-sdk';
import type {
  ConversationItem,
  MessageItem,
  PublicUserItem,
  SelfUserInfo,
  WSEvent,
} from '@openim/wasm-client-sdk';

export type ConnectionState = 'idle' | 'connecting' | 'connected' | 'failed' | 'expired' | 'kicked';

export type LoginInput = {
  userID: string;
  token: string;
  apiAddr: string;
  wsAddr: string;
};

const operationID = () => `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export const openim = getSDK({
  coreWasmPath: '/openIM.wasm',
  sqlWasmPath: '/sql-wasm.wasm',
});

export const sdkEnums = {
  SessionType,
  ViewType,
};

let listenersReady = false;

export function bindOpenIMListeners(callbacks: {
  onConnection: (state: ConnectionState, detail?: string) => void;
  onMessages: (messages: MessageItem[]) => void;
  onConversations: (conversations: ConversationItem[]) => void;
  onSync?: (detail: string) => void;
}) {
  if (listenersReady) return;
  listenersReady = true;

  openim.on(CbEvents.OnConnecting, () => callbacks.onConnection('connecting'));
  openim.on(CbEvents.OnConnectSuccess, () => callbacks.onConnection('connected'));
  openim.on(CbEvents.OnConnectFailed, (event: WSEvent) => {
    callbacks.onConnection('failed', `${event.errCode || ''} ${event.errMsg || '连接失败'}`.trim());
  });
  openim.on(CbEvents.OnUserTokenExpired, () => callbacks.onConnection('expired', '登录已过期'));
  openim.on(CbEvents.OnUserTokenInvalid, () => callbacks.onConnection('expired', '登录凭证无效'));
  openim.on(CbEvents.OnKickedOffline, () => callbacks.onConnection('kicked', '账号已在其他端登录'));
  openim.on(CbEvents.OnRecvNewMessages, (event: WSEvent<MessageItem[]>) => {
    callbacks.onMessages(event.data || []);
  });
  openim.on(CbEvents.OnNewConversation, (event: WSEvent<ConversationItem[]>) => {
    callbacks.onConversations(event.data || []);
  });
  openim.on(CbEvents.OnConversationChanged, (event: WSEvent<ConversationItem[]>) => {
    callbacks.onConversations(event.data || []);
  });
  openim.on(CbEvents.OnSyncServerStart, () => callbacks.onSync?.('正在同步服务器消息'));
  openim.on(CbEvents.OnSyncServerFinish, () => callbacks.onSync?.('同步完成'));
  openim.on(CbEvents.OnSyncServerFailed, () => callbacks.onSync?.('同步失败'));
}

export async function loginOpenIM(input: LoginInput) {
  return openim.login(
    {
      userID: input.userID.trim(),
      token: input.token.trim(),
      platformID: Platform.Web,
      apiAddr: input.apiAddr.trim(),
      wsAddr: input.wsAddr.trim(),
      logLevel: LogLevel.Warn,
      isLogStandardOutput: false,
      isExternalExtensions: false,
    },
    operationID(),
  );
}

export async function logoutOpenIM() {
  return openim.logout(operationID()).catch(() => undefined);
}

export async function getSelfInfo(): Promise<SelfUserInfo | null> {
  const response = await openim.getSelfUserInfo(operationID());
  return response.data || null;
}

export async function getConversations() {
  const response = await openim.getAllConversationList(operationID());
  return response.data || [];
}

export async function getDirectConversation(userID: string) {
  const response = await openim.getOneConversation(
    {
      sourceID: userID,
      sessionType: SessionType.Single,
    },
    operationID(),
  );
  return response.data;
}

export async function getConversationMessages(conversationID: string, count = 40) {
  const response = await openim.getAdvancedHistoryMessageListReverse(
    {
      conversationID,
      count,
      startClientMsgID: '',
      viewType: ViewType.History,
    },
    operationID(),
  );
  return response.data?.messageList || [];
}

export async function sendTextMessage(text: string, conversation: ConversationItem, fallbackRecvID = '') {
  const message = (await openim.createTextMessage(text, operationID())).data;
  if (!message) throw new Error('OpenIM 未返回可发送的消息体');

  const response = await openim.sendMessage(
    {
      recvID: conversation.userID || fallbackRecvID,
      groupID: conversation.groupID || '',
      message,
    },
    operationID(),
  );

  return response.data || message;
}

export async function getUsersInfo(userIDs: string[]): Promise<PublicUserItem[]> {
  const response = await openim.getUsersInfo(userIDs, operationID());
  return response.data || [];
}

export function friendlyError(error: unknown) {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const item = error as { errMsg?: string; errDlt?: string; message?: string; errCode?: number };
    return item.errDlt || item.errMsg || item.message || `OpenIM error ${item.errCode || ''}`.trim();
  }
  return '未知错误';
}

export type { ConversationItem, MessageItem, SelfUserInfo };
