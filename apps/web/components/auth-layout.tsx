import Image from "next/image"
import Link from "next/link"

interface AuthLayoutProps {
  children: React.ReactNode
  variant?: "sign-in" | "sign-up" | "center"
}

export function AuthLayout({ children, variant = "sign-in" }: AuthLayoutProps) {
  if (variant === "center") {
    return (
      <main
        id="main-content"
        className="flex min-h-svh flex-col items-center justify-center gap-6 bg-background p-6 md:p-10"
      >
        <div className="w-full max-w-sm">{children}</div>
      </main>
    )
  }

  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      {/* The form column is the page's main landmark; the image column is
          decorative, so it is hidden from assistive technology. */}
      <main id="main-content" className="flex flex-col gap-4 p-6 md:p-10">
        <div className="flex justify-center gap-2 md:justify-start">
          <Link href="/" className="flex items-center gap-2 font-medium">
            <Image
              src="/logo.png"
              alt="Telehealth"
              width={24}
              height={24}
              className="size-6 rounded-md object-cover"
            />
            Telehealth
          </Link>
        </div>
        <div className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-sm px-1">{children}</div>
        </div>
      </main>
      <div className="relative hidden bg-muted lg:block" aria-hidden="true">
        <Image
          src={
            variant === "sign-in" ? "/sign-in-image.png" : "/sign-up-image.png"
          }
          alt=""
          fill
          priority
          sizes="(max-width: 1024px) 100vw, 50vw"
          className="object-cover object-center"
        />
      </div>
    </div>
  )
}
