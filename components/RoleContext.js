'use client';
import { createContext, useContext } from 'react';

const Ctx = createContext({ roles: [], name: '', email: '' });

export function RoleProvider({ roles, name, email, children }) {
  return <Ctx.Provider value={{ roles: roles || [], name: name || '', email: email || '' }}>{children}</Ctx.Provider>;
}
export const useAuthInfo = () => useContext(Ctx);
