// Shared role labels. Database codes stay HR_ADMIN / RECRUITER / LINE_MANAGER;
// only the names shown on screen are friendlier.
export const ROLE_LABEL = { HR_ADMIN: 'Admin', RECRUITER: 'HR', LINE_MANAGER: 'Line Manager' };
export const ROLE_NOTE = {
  HR_ADMIN: 'Full access, including user access and who is HR',
  RECRUITER: 'HR work: tests, master data, invite Line Managers and link them to positions',
  LINE_MANAGER: 'See own positions, suggested tests and evaluate candidates',
};
export const roleLabel = (code) => ROLE_LABEL[code] || code;
export const rolesText = (roles = []) => roles.map(roleLabel).join(' · ');
export const initialsOf = (name = '') => {
  const parts = String(name).trim().split(/[\s@.]+/).filter(Boolean);
  return (parts.slice(0, 2).map(p => p[0]).join('') || 'U').toUpperCase();
};
export const homeFor = (roles = []) =>
  roles.includes('HR_ADMIN') || roles.includes('RECRUITER') ? '/workspace'
  : roles.includes('LINE_MANAGER') ? '/manager' : '/unauthorized';
