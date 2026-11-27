import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { getStoredUser, getToken, login as loginApi, logout as logoutApi } from "../utils/auth";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => getStoredUser());
  const [token, setToken] = useState(() => getToken());

  // Keep auth in sync across browser tabs (login/logout in another tab).
  useEffect(() => {
    const handleStorage = () => {
      setUser(getStoredUser());
      setToken(getToken());
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  async function login(credentials) {
    const { token: nextToken, user: nextUser } = await loginApi(credentials);
    setToken(nextToken);
    setUser(nextUser);
    return nextUser;
  }

  function logout() {
    logoutApi();
    setToken(null);
    setUser(null);
  }

  const value = useMemo(
    () => ({ user, token, isAuthenticated: Boolean(token && user), login, logout }),
    [user, token]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
