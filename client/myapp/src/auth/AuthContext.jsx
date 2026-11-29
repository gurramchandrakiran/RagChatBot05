/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { api, initializeCsrf } from "../api/client";

const AuthContext = createContext(null);

function errorMessage(error) {
  return error.response?.data?.error || "The request could not be completed.";
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  async function loadUser() {
    try {
      await initializeCsrf();
      const response = await api.get("/api/auth/me");
      setUser(response.data.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadUser();
  }, []);

  async function login(email, password) {
    await initializeCsrf();
    const response = await api.post("/api/auth/login", { email, password });
    setUser(response.data.user);
    return response.data.user;
  }

  async function register(values) {
    await initializeCsrf();
    const response = await api.post("/api/auth/register", values);
    return response.data;
  }

  async function logout() {
    try {
      await api.post("/api/auth/logout");
    } finally {
      setUser(null);
    }
  }

  const value = useMemo(() => ({
    user,
    loading,
    login,
    register,
    logout,
    refreshUser: loadUser,
    requestError: errorMessage,
  }), [user, loading]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider.");
  return context;
}
