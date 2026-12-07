import { AuthLayout } from "@/components/auth-layout"
import { SignInForm } from "@/components/sign-in-form"
import { getEnabledSocialProviders } from "@/lib/social-providers"

export default function SignInPage() {
  return (
    <AuthLayout variant="center">
      <SignInForm socialProviders={getEnabledSocialProviders()} />
    </AuthLayout>
  )
}
