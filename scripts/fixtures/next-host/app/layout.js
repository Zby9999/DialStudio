import 'mallestudio/styles.css';

export const metadata = { title: 'Next.js fixture' };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
