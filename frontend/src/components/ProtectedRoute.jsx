import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function ProtectedRoute({ redirect = '/login' }) {
  const { user, loading } = useAuth() || {};
  if (loading) return <div className="p-6 text-center text-sm opacity-70">Loading...</div>;
  if (!user) return <Navigate to={redirect} replace />;
  return <Outlet />;
}
