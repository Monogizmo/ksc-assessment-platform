import './globals.css';
export const metadata = {
  title: 'Assessment Center | Recruitment Assessment Platform',
  description: 'Centralized recruitment assessment management platform',
};
export const viewport = { width: 'device-width', initialScale: 1 };
export default function RootLayout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}
