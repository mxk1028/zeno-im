export type AuthMode = 'login' | 'register';

export type AuthSession = {
  user: {
    userID: string;
    nickname: string;
    createdAt?: string;
  };
  im: {
    token: string;
    apiAddr: string;
    wsAddr: string;
  };
};

export type AuthInput = {
  userID: string;
  password: string;
  nickname?: string;
};

export async function authenticate(mode: AuthMode, input: AuthInput): Promise<AuthSession> {
  const response = await fetch(`/api/auth/${mode}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.message || '登录服务暂时不可用');
  }

  return payload as AuthSession;
}
