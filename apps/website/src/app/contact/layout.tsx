import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Contact',
  description:
    'How to reach the Recurrsive maintainers: GitHub issues for bugs and feature requests, discussions for questions.',
};

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return children;
}
