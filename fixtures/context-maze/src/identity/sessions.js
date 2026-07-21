const sessions = new Map();

export function beginSession(userId, device) {
  const session = { id: `${userId}:${Date.now()}`, userId, device, createdAt: new Date().toISOString(), seenAt: new Date().toISOString() };
  sessions.set(session.id, session);
  return session;
}

export function touchSession(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) return null;
  session.seenAt = new Date().toISOString();
  return session;
}

export function activeSessions(userId) {
  return [...sessions.values()].filter((session) => session.userId === userId);
}
