export const isAdminUser = (user) => !!user && user?.role === 'admin';

export default isAdminUser;
