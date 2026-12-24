import { AuthForm } from "@/components/auth-form";

export default async function RegisterPage({
  searchParams
}: {
  searchParams: Promise<{ next?: string | string[]; error?: string | string[] }>;
}) {
  const params = await searchParams;
  const nextPath = Array.isArray(params.next) ? params.next[0] : params.next;
  const callbackError = Array.isArray(params.error) ? params.error[0] : params.error;
  return <AuthForm mode="register" nextPath={nextPath} callbackError={callbackError} />;
}
