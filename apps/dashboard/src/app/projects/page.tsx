import { redirect } from 'next/navigation';

/** The projects list is the workspace's home. */
export default function ProjectsIndex(): never {
  redirect('/');
}
