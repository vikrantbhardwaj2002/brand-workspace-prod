import React, { useEffect } from "react";
import { useAuth } from "../context/AuthContext";

// Guards its children: if the user is not authenticated it redirects to the
// login page, remembering where they were trying to go so they can be sent
// back after signing in.
export default function ProtectedRoute({ children, currentPath, onNavigate }) {
  const { isAuthenticated } = useAuth();

  useEffect(() => {
    if (!isAuthenticated) {
      try {
        if (currentPath && currentPath !== "/login") {
          // Keep the link's filters (?…) too, so a shared filtered link still works after signing in.
          window.sessionStorage.setItem("brand-workspace-redirect", currentPath + window.location.search);
        }
      } catch {
        // sessionStorage is optional.
      }
      onNavigate?.("/login");
    }
  }, [isAuthenticated, currentPath, onNavigate]);

  if (!isAuthenticated) return null;
  return children;
}
