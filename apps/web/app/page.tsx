"use client"

import { useQuery } from "@tanstack/react-query"
import type { UserDto } from "@workspace/shared"
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@workspace/ui/components/accordion"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Checkbox } from "@workspace/ui/components/checkbox"
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@workspace/ui/components/hover-card"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { Progress } from "@workspace/ui/components/progress"
import {
  RadioGroup,
  RadioGroupItem,
} from "@workspace/ui/components/radio-group"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Slider } from "@workspace/ui/components/slider"
import { cn } from "@workspace/ui/lib/utils"
import {
  ArrowRight,
  BadgeCheck,
  Brain,
  CalendarCheck,
  CheckCircle2,
  FileCheck,
  FileText,
  HeartPulse,
  Lock,
  MessageCircleQuestion,
  Phone,
  Pill,
  RotateCcw,
  Scan,
  Search,
  ShieldCheck,
  Sliders,
  Sparkles,
  Star,
  Stethoscope,
  UserCheck,
  Video,
  Wind,
} from "lucide-react"
import Image from "next/image"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { Footer } from "@/components/homepage/footer"
import { Header } from "@/components/homepage/header"
import { useScrollReveal } from "@/hooks/use-scroll-reveal"
import { authClient } from "@/lib/auth-client"
import { useTRPC } from "@/lib/trpc/client"

const TRUST_BADGES = [
  { icon: BadgeCheck, label: "PRC-Licensed Doctors" },
  { icon: ShieldCheck, label: "End-to-End Encrypted" },
  { icon: Sparkles, label: "Instant E-Prescriptions" },
]

const QUICK_SPECIALTIES = [
  "General Practice",
  "Cardiology",
  "Dermatology",
  "Pediatrics",
  "Psychiatry",
  "Neurology",
]

function SkeletonBlock({ className }: { className?: string }) {
  return <Skeleton className={className} />
}

const STEPS = [
  {
    step: "01",
    title: "Find Your Specialist",
    description:
      "Search licensed physicians by specialty, symptoms, or availability. Compare ratings and consultation fees transparently.",
    icon: UserCheck,
  },
  {
    step: "02",
    title: "Join Secure Video Call",
    description:
      "Connect face-to-face right in your web browser or phone. No app downloads required—completely private and encrypted.",
    icon: Video,
  },
  {
    step: "03",
    title: "Get Prescriptions & Records",
    description:
      "Receive official digital prescriptions, medical notes, and lab referrals immediately saved to your health portal.",
    icon: FileText,
  },
]

const KEY_BENEFITS = [
  {
    icon: CalendarCheck,
    title: "Real-Time Scheduling",
    desc: "Book available doctor slots in under 60 seconds with instant calendar confirmation.",
  },
  {
    icon: Pill,
    title: "Digital E-Prescriptions",
    desc: "Digital e-prescriptions you can present at any licensed pharmacy.",
  },
  {
    icon: Lock,
    title: "Private & Secure",
    desc: "Encrypted connections for consultations, full patient data sovereignty, and complete audit logs.",
  },
  {
    icon: Sparkles,
    title: "AI-Assisted Guidance",
    desc: "Intelligent symptom triage helps you find the right medical specialty in seconds.",
  },
]

type SymptomCategory = {
  id: string
  label: string
  icon: typeof HeartPulse
  hint: string
  symptoms: { label: string; specialty: string; urgency: string }[]
}

const CATEGORIES: SymptomCategory[] = [
  {
    id: "heart",
    label: "Chest & heart",
    icon: HeartPulse,
    hint: "Chest discomfort, palpitations",
    symptoms: [
      {
        label: "Chest pain or tightness",
        specialty: "Cardiology",
        urgency: "See a doctor today",
      },
      {
        label: "Irregular heartbeat",
        specialty: "Cardiology",
        urgency: "Book within 24h",
      },
      {
        label: "Shortness of breath on exertion",
        specialty: "Cardiology",
        urgency: "Book within 24h",
      },
    ],
  },
  {
    id: "lungs",
    label: "Breathing & cough",
    icon: Wind,
    hint: "Cough, colds, flu-like symptoms",
    symptoms: [
      {
        label: "Persistent dry or wet cough",
        specialty: "General Practice",
        urgency: "Book within 48h",
      },
      {
        label: "Fever + severe body aches",
        specialty: "General Practice",
        urgency: "Book within 24h",
      },
      {
        label: "Wheezing or asthma flare",
        specialty: "Pulmonology",
        urgency: "See a doctor today",
      },
    ],
  },
  {
    id: "skin",
    label: "Skin & rashes",
    icon: Scan,
    hint: "Rashes, irritation, acne",
    symptoms: [
      {
        label: "New or rapidly changing rash",
        specialty: "Dermatology",
        urgency: "Book within 48h",
      },
      {
        label: "Severe itchy hives or eczema",
        specialty: "Dermatology",
        urgency: "Book within 48h",
      },
      {
        label: "Persistent acne breakouts",
        specialty: "Dermatology",
        urgency: "Book within 1 week",
      },
    ],
  },
  {
    id: "general",
    label: "General health",
    icon: Stethoscope,
    hint: "Headaches, fatigue, check-ups",
    symptoms: [
      {
        label: "Frequent recurring headaches",
        specialty: "General Practice",
        urgency: "Book within 48h",
      },
      {
        label: "Unexplained fatigue & weakness",
        specialty: "Internal Medicine",
        urgency: "Book within 48h",
      },
      {
        label: "Routine medical clearance",
        specialty: "General Practice",
        urgency: "Anytime",
      },
    ],
  },
]

const URGENCY_TONE: Record<string, string> = {
  "See a doctor today":
    "bg-destructive/10 text-destructive border-destructive/20",
  "Book within 24h": "bg-warning/15 text-warning border-warning/30",
  "Book within 48h": "bg-warning/10 text-warning border-warning/20",
  "Book within 1 week": "bg-muted text-muted-foreground border-border",
  Anytime: "bg-muted text-muted-foreground border-border",
}

const SPECIALTY_TABS = [
  "All",
  "General Practice",
  "Cardiology",
  "Dermatology",
  "Pediatrics",
  "Psychiatry",
  "Neurology",
]

const FAQS = [
  {
    q: "How does a video consultation actually work?",
    a: "Book a slot with a doctor, and at appointment time you'll get a secure video room — no app download needed, it opens right in your browser. You'll talk face-to-face, and any prescription or follow-up notes land in your records immediately after.",
  },
  {
    q: "Do I need to leave my house to see a doctor?",
    a: "Nope. Consultations happen wherever you are — your phone on the commute, your laptop at home, or a tablet on the couch. Your session moves with you, and nothing is lost between devices.",
  },
  {
    q: "Is my medical information private and secure?",
    a: "Yes. Video calls, messages, and records are encrypted in transit and at rest, and every action is logged. Your data is only ever visible to you and the doctors you choose to share it with — we never sell it.",
  },
  {
    q: "Can I get a prescription without visiting a clinic?",
    a: "For most conditions, yes. Doctors can issue e-prescriptions after your video visit, which you can download, save, or send straight to your pharmacy.",
  },
  {
    q: "What if I'm not sure which doctor I need?",
    a: "Use the symptom checker above — answer two quick questions and we'll point you to the right specialist. You can also browse doctor profiles, specialties, and reviews before booking.",
  },
  {
    q: "How much does it cost to get started?",
    a: "Creating an account and browsing doctors is completely free. You only pay when you book a consultation, at the fee the doctor sets — shown clearly before you confirm.",
  },
]

const SECURITY_FEATURES = [
  {
    icon: BadgeCheck,
    title: "PRC-Verified Credentials",
    description:
      "Every practicing doctor on our platform is verified through active professional medical licenses and credential review.",
  },
  {
    icon: Lock,
    title: "Encrypted Connections",
    description:
      "All video consultations, chat messages, and electronic medical records are transmitted over industry-standard encrypted connections.",
  },
  {
    icon: FileCheck,
    title: "Data Sovereignty & Consent",
    description:
      "You retain complete control of your health records with explicit data access consent controls and transparent audit trails.",
  },
]

export default function Page() {
  const router = useRouter()
  const [searchQuery, setSearchQuery] = useState("")
  const { data: session, isPending, refetch } = authClient.useSession()

  const [category, setCategory] = useState<SymptomCategory | null>(null)
  const [selectedSymptom, setSelectedSymptom] = useState<string>("")
  const [severity, setSeverity] = useState<number>(4)
  const [hasFever, setHasFever] = useState(false)
  const [hasFatigue, setHasFatigue] = useState(false)
  const [consultationMode, setConsultationMode] = useState<"video" | "voice">(
    "video",
  )
  const [result, setResult] = useState<{
    label: string
    specialty: string
    urgency: string
  } | null>(null)
  const [activeSpecialty, setActiveSpecialty] = useState("All")
  const trpc = useTRPC()
  const { data: dynamicDoctors, isPending: isDoctorsLoading } = useQuery(
    trpc.doctors.list.queryOptions({}),
  )

  async function handleSignOut() {
    await authClient.signOut()
    refetch()
  }

  function handleSearch(e: React.FormEvent) {
    e.preventDefault()
    if (searchQuery.trim()) {
      router.push(
        `/patient/appointments/book?search=${encodeURIComponent(searchQuery.trim())}`,
      )
    } else {
      const doctorsEl = document.querySelector("#doctors")
      doctorsEl?.scrollIntoView({ behavior: "smooth" })
    }
  }

  function reset() {
    setCategory(null)
    setSelectedSymptom("")
    setSeverity(4)
    setHasFever(false)
    setHasFatigue(false)
    setResult(null)
  }

  function handleAssess() {
    if (!category) return
    const match =
      category.symptoms.find((s) => s.label === selectedSymptom) ||
      category.symptoms[0]
    if (match) {
      let finalUrgency = match.urgency
      if (severity >= 8) {
        finalUrgency = "See a doctor today"
      }
      setResult({
        ...match,
        urgency: finalUrgency,
      })
    }
  }

  const currentStepProgress = !category ? 25 : !result ? 65 : 100

  const allDoctors =
    dynamicDoctors?.map((doc) => ({
      id: doc.id,
      name: doc.user.name ?? "Doctor profile",
      specialty: doc.specialty,
      rating: doc.averageRating,
      reviews: doc.totalReviews,
      image: doc.user.image,
      isVerified: doc.isVerified,
    })) ?? []

  const filteredDoctors =
    activeSpecialty === "All"
      ? allDoctors
      : allDoctors.filter((doc) =>
          doc.specialty?.toLowerCase().includes(activeSpecialty.toLowerCase()),
        )

  const user = session?.user as unknown as UserDto | undefined
  const workspacePath =
    user?.role === "ADMIN"
      ? "/admin/dashboard"
      : user?.role === "DOCTOR"
        ? "/doctor/dashboard"
        : "/patient/dashboard"

  const dashboardLabel =
    user?.role === "ADMIN"
      ? "Open admin dashboard"
      : user?.role === "DOCTOR"
        ? "Open doctor workspace"
        : "Open patient dashboard"

  const scrollRef = useScrollReveal()

  return (
    <main
      id="main-content"
      ref={scrollRef}
      className="min-h-svh bg-background text-foreground"
    >
      {/* Fixed global nav */}
      <Header
        isAuthenticated={Boolean(session)}
        onCreateAccount={() => router.push("/sign-up")}
        onSignIn={() => router.push("/sign-in")}
        onSignOut={handleSignOut}
        onDashboard={() => router.push(workspacePath)}
      />

      {/* ── Minimalist Centered Hero ───────────────────────────────────────── */}
      <section
        id="top"
        className="relative isolate overflow-hidden pt-10 pb-16 sm:pt-14 sm:pb-20 md:pt-16"
      >
        <div className="relative mx-auto max-w-4xl px-5 text-center sm:px-8">
          {/* Status Pill */}
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/[0.08] px-4 py-1.5 text-xs font-semibold text-primary reveal-on-scroll">
            <span className="size-2 rounded-full bg-primary" />
            Licensed Doctors Available Online
          </div>

          {/* Headline */}
          <h1
            className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl lg:text-6xl text-foreground reveal-on-scroll"
            style={{ transitionDelay: "60ms" }}
          >
            Connect with Licensed Doctors{" "}
            <span className="text-primary">in Minutes</span>
          </h1>

          {/* Subtitle */}
          <p
            className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground reveal-on-scroll"
            style={{ transitionDelay: "120ms" }}
          >
            Book a virtual consultation, speak face-to-face in a secure video
            room, and receive official electronic prescriptions—all without the
            waiting room.
          </p>

          {/* Direct Search Bar */}
          <div
            className="mx-auto mt-9 max-w-xl rounded-2xl border border-border/80 bg-card p-2 shadow-sm reveal-on-scroll"
            style={{ transitionDelay: "180ms" }}
          >
            <form
              onSubmit={handleSearch}
              className="flex flex-col gap-2 sm:flex-row"
            >
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="homepage-doctor-search"
                  type="text"
                  aria-label="Search doctors by name, specialty, or condition"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search doctor name, specialty, or condition..."
                  className="h-11 border-none bg-transparent pl-10 pr-3 text-sm shadow-none focus-visible:ring-0"
                />
              </div>
              <Button
                type="submit"
                size="default"
                className="h-11 rounded-xl bg-primary px-6 font-medium shadow-sm"
              >
                Find Doctor
                <ArrowRight className="ml-1.5 size-4" />
              </Button>
            </form>

            <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 px-2 pb-1 border-t border-border/40 pt-2.5">
              <span className="text-[11px] font-semibold text-muted-foreground mr-1">
                Popular:
              </span>
              {QUICK_SPECIALTIES.map((spec) => (
                <button
                  key={spec}
                  type="button"
                  onClick={() => {
                    setSearchQuery(spec)
                    router.push(
                      `/patient/appointments/book?specialty=${encodeURIComponent(spec)}`,
                    )
                  }}
                  className="rounded-full border border-border/70 bg-muted/40 px-2.5 py-0.5 text-[11px] text-muted-foreground transition hover:border-primary/40 hover:bg-primary/[0.08] hover:text-primary"
                >
                  {spec}
                </button>
              ))}
            </div>
          </div>

          {/* Action buttons */}
          <div
            className="mt-8 flex flex-col items-center justify-center gap-3.5 sm:flex-row reveal-on-scroll"
            style={{ transitionDelay: "240ms" }}
          >
            {isPending ? (
              <>
                <SkeletonBlock className="h-12 w-48 rounded-xl" />
                <SkeletonBlock className="h-12 w-32 rounded-xl" />
              </>
            ) : session ? (
              <Button
                size="lg"
                onClick={() => router.push(workspacePath)}
                className="h-12 rounded-xl bg-primary px-8 text-base font-semibold shadow-md shadow-primary/20"
              >
                {dashboardLabel}
                <ArrowRight className="ml-2 size-4.5" />
              </Button>
            ) : (
              <>
                <Button
                  size="lg"
                  onClick={() => router.push("/patient/appointments/book")}
                  className="h-12 rounded-xl bg-primary px-8 text-base font-semibold text-primary-foreground shadow-md shadow-primary/20"
                >
                  Book a Consultation
                  <ArrowRight className="ml-2 size-4.5" />
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  onClick={() => router.push("/sign-in")}
                  className="h-12 rounded-xl border-border/80 px-7 text-base font-medium hover:bg-muted"
                >
                  Sign in
                </Button>
              </>
            )}
          </div>

          {/* Trust bullet row */}
          <div
            className="mt-12 flex flex-wrap items-center justify-center gap-x-8 gap-y-3 border-t border-border/60 pt-8 reveal-on-scroll"
            style={{ transitionDelay: "300ms" }}
          >
            {TRUST_BADGES.map((b) => (
              <span
                key={b.label}
                className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground"
              >
                <b.icon className="size-4 text-primary" />
                {b.label}
              </span>
            ))}
          </div>
        </div>
      </section>

      <section
        id="how-it-works"
        className="relative scroll-mt-24 py-20 sm:py-28 border-t border-border/60"
      >
        <div className="relative mx-auto max-w-7xl px-5 sm:px-8">
          {/* Section Header */}
          <div className="mb-14 text-center reveal-on-scroll">
            <Badge className="rounded-full border-primary/25 bg-primary/[0.08] px-3.5 py-1 text-xs font-semibold text-primary">
              How It Works
            </Badge>
            <h2 className="mt-4 font-display text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl text-foreground">
              Healthcare made simple in{" "}
              <span className="text-primary">3 steps</span>
            </h2>
            <p className="mx-auto mt-4 max-w-2xl text-base text-muted-foreground">
              From booking your consultation to receiving your prescription, the
              entire process is effortless.
            </p>
          </div>

          {/* 3 Step Cards */}
          <div className="grid gap-6 md:grid-cols-3 stagger-children">
            {STEPS.map((item) => {
              const Icon = item.icon
              return (
                <div
                  key={item.step}
                  className="relative flex flex-col justify-between rounded-2xl border border-border/80 bg-card p-6 shadow-sm transition-all hover:border-primary/40 hover:shadow-md reveal-on-scroll"
                >
                  <div>
                    <div className="flex items-center justify-between mb-5">
                      <span className="font-mono text-2xl font-bold text-primary">
                        {item.step}
                      </span>
                      <div className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <Icon className="size-5" />
                      </div>
                    </div>
                    <h3 className="text-lg font-bold text-card-foreground mb-2">
                      {item.title}
                    </h3>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {item.description}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Secondary Benefit Grid */}
          <div className="mt-16 grid gap-5 sm:grid-cols-2 lg:grid-cols-4 stagger-children">
            {KEY_BENEFITS.map((benefit) => {
              const Icon = benefit.icon
              return (
                <div
                  key={benefit.title}
                  className="rounded-xl border border-border/60 bg-muted/20 p-5 reveal-on-scroll"
                >
                  <Icon className="size-5 text-primary mb-3" />
                  <h4 className="text-sm font-semibold text-foreground mb-1">
                    {benefit.title}
                  </h4>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {benefit.desc}
                  </p>
                </div>
              )
            })}
          </div>
        </div>
      </section>
      <section
        id="symptoms"
        className="relative scroll-mt-24 py-20 sm:py-28 border-t border-border/60"
      >
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="grid gap-12 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
            {/* Copy */}
            <div className="reveal-on-scroll">
              <Badge className="rounded-full border-primary/25 bg-primary/[0.08] px-3.5 py-1 text-xs font-semibold text-primary">
                <Sparkles className="mr-1.5 size-3.5" />
                AI Symptom Triage
              </Badge>
              <h2 className="mt-4 font-display text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl text-foreground">
                Not sure which specialist to see?
              </h2>
              <p className="mt-4 max-w-md text-base leading-relaxed text-muted-foreground">
                Answer a few quick questions to assess symptom severity and get
                an instant physician match with booking guidance.
              </p>
              <ul className="mt-7 space-y-3 text-sm text-muted-foreground">
                {[
                  "Instant clinical discipline recommendation",
                  "Pain & severity scoring slider",
                  "Free to use — no account required to check",
                ].map((li) => (
                  <li key={li} className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                    <span>{li}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Interactive widget */}
            <div
              className="reveal-on-scroll"
              style={{ transitionDelay: "120ms" }}
            >
              <div className="relative rounded-2xl border border-border/80 bg-card p-6 shadow-sm sm:p-8">
                {/* Progress header */}
                <div className="mb-6 space-y-2 border-b border-border/60 pb-4">
                  <div className="flex items-center justify-between text-xs font-semibold text-muted-foreground">
                    <span>Triage Assessment Progress</span>
                    <span>{currentStepProgress}%</span>
                  </div>
                  <Progress
                    value={currentStepProgress}
                    aria-label="Triage assessment progress"
                    className="h-1.5 rounded-full"
                  />
                </div>

                {/* Step 1: Category Selection */}
                {!category && !result && (
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="font-display text-lg font-bold text-foreground">
                        Step 1: Select Affected Area
                      </h3>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {CATEGORIES.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setCategory(c)
                            setSelectedSymptom(c.symptoms[0]?.label ?? "")
                          }}
                          className="group flex items-center gap-3.5 rounded-xl border border-border/80 bg-background p-4 text-left transition hover:border-primary/40 hover:bg-primary/[0.04]"
                        >
                          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary transition group-hover:bg-primary group-hover:text-primary-foreground">
                            <c.icon className="size-5" />
                          </span>
                          <span>
                            <span className="block text-sm font-semibold text-foreground">
                              {c.label}
                            </span>
                            <span className="mt-0.5 block text-xs text-muted-foreground">
                              {c.hint}
                            </span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Step 2: Severity Slider + Symptom Options */}
                {category && !result && (
                  <div className="space-y-6">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={reset}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground transition hover:text-foreground"
                      >
                        <RotateCcw className="size-3.5" />
                        Back to categories
                      </button>
                      <span className="text-xs font-semibold text-primary">
                        {category.label}
                      </span>
                    </div>

                    {/* Symptom Picker */}
                    <div>
                      <Label className="text-xs font-bold text-foreground uppercase tracking-wider mb-2 block">
                        Specific Symptom
                      </Label>
                      <div className="space-y-2">
                        {category.symptoms.map((s) => (
                          <button
                            key={s.label}
                            type="button"
                            onClick={() => setSelectedSymptom(s.label)}
                            className={cn(
                              "flex w-full items-center justify-between rounded-xl border p-3 text-left text-sm transition",
                              selectedSymptom === s.label
                                ? "border-primary bg-primary/10 font-semibold text-primary"
                                : "border-border/80 bg-background text-foreground hover:border-border",
                            )}
                          >
                            <span>{s.label}</span>
                            {selectedSymptom === s.label && (
                              <CheckCircle2 className="size-4 text-primary shrink-0" />
                            )}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Pain & Severity Slider */}
                    <div className="space-y-3 rounded-xl border border-border/80 bg-background/60 p-4">
                      <div className="flex items-center justify-between text-xs">
                        <Label className="font-semibold text-foreground flex items-center gap-1.5">
                          <Sliders className="size-3.5 text-primary" />
                          Discomfort Severity Level:
                        </Label>
                        <span className="font-bold text-primary px-2 py-0.5 rounded bg-primary/10">
                          {severity} / 10
                        </span>
                      </div>
                      <Slider
                        value={[severity]}
                        onValueChange={(val) =>
                          setSeverity(
                            Array.isArray(val) ? (val[0] ?? 4) : Number(val),
                          )
                        }
                        min={1}
                        max={10}
                        className="py-1"
                      />
                      <div className="flex justify-between text-[11px] text-muted-foreground">
                        <span>Mild (1)</span>
                        <span>Moderate (5)</span>
                        <span>Severe (10)</span>
                      </div>
                    </div>

                    {/* Additional Symptoms Checkbox */}
                    <div className="space-y-2.5 pt-1">
                      <Label className="text-xs font-bold text-foreground uppercase tracking-wider block">
                        Accompanying Factors
                      </Label>
                      <div className="flex flex-wrap gap-4">
                        <div className="flex items-center gap-2">
                          <Checkbox
                            id="fever-check"
                            checked={hasFever}
                            onCheckedChange={(c) => setHasFever(Boolean(c))}
                          />
                          <Label
                            htmlFor="fever-check"
                            className="text-xs text-foreground cursor-pointer font-normal"
                          >
                            High temperature / fever
                          </Label>
                        </div>
                        <div className="flex items-center gap-2">
                          <Checkbox
                            id="fatigue-check"
                            checked={hasFatigue}
                            onCheckedChange={(c) => setHasFatigue(Boolean(c))}
                          />
                          <Label
                            htmlFor="fatigue-check"
                            className="text-xs text-foreground cursor-pointer font-normal"
                          >
                            Severe fatigue / weakness
                          </Label>
                        </div>
                      </div>
                    </div>

                    {/* Preferred Mode RadioGroup */}
                    <div className="space-y-2 pt-1 border-t border-border/60">
                      <Label className="text-xs font-bold text-foreground uppercase tracking-wider block pt-2">
                        Preferred Consultation Mode
                      </Label>
                      <RadioGroup
                        value={consultationMode}
                        onValueChange={(val) =>
                          setConsultationMode(val as "video" | "voice")
                        }
                        className="flex gap-4"
                      >
                        <div className="flex items-center gap-2">
                          <RadioGroupItem value="video" id="mode-video" />
                          <Label
                            htmlFor="mode-video"
                            className="text-xs font-medium cursor-pointer flex items-center gap-1"
                          >
                            <Video className="size-3.5 text-primary" /> HD Video
                            Call
                          </Label>
                        </div>
                        <div className="flex items-center gap-2">
                          <RadioGroupItem value="voice" id="mode-voice" />
                          <Label
                            htmlFor="mode-voice"
                            className="text-xs font-medium cursor-pointer flex items-center gap-1"
                          >
                            <Phone className="size-3.5 text-primary" /> Voice
                            Call
                          </Label>
                        </div>
                      </RadioGroup>
                    </div>

                    <Button
                      onClick={handleAssess}
                      className="w-full h-11 rounded-xl bg-primary font-semibold text-primary-foreground hover:bg-primary/90 shadow-sm"
                    >
                      Generate Recommendation
                      <ArrowRight className="ml-2 size-4" />
                    </Button>
                  </div>
                )}

                {/* Step 3: Recommendation Result */}
                {result && (
                  <div className="space-y-6">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-success/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-success">
                        <Brain className="size-3.5" />
                        Triage Recommendation
                      </span>
                      <button
                        type="button"
                        onClick={reset}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground transition hover:text-foreground"
                      >
                        <RotateCcw className="size-3.5" />
                        Start over
                      </button>
                    </div>

                    <div className="flex items-center gap-4 rounded-xl border border-border/80 bg-background/60 p-4">
                      <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                        <Stethoscope className="size-6" />
                      </span>
                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          Recommended Medical Discipline
                        </div>
                        <div className="font-display text-xl font-bold text-foreground">
                          {result.specialty}
                        </div>
                      </div>
                    </div>

                    <p className="text-sm leading-relaxed text-muted-foreground">
                      For reported symptom <strong>"{result.label}"</strong>{" "}
                      with a severity score of <strong>{severity}/10</strong>,
                      scheduling a consultation with a board-certified{" "}
                      <strong>{result.specialty}</strong> specialist is
                      recommended.
                    </p>

                    <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
                      <Button
                        onClick={() => {
                          const targetUrl = `/patient/appointments/book?specialty=${encodeURIComponent(result.specialty)}&symptom=${encodeURIComponent(result.label)}`
                          router.push(
                            session
                              ? targetUrl
                              : `/sign-up?callbackUrl=${encodeURIComponent(targetUrl)}`,
                          )
                        }}
                        className="w-full sm:flex-1 h-11 rounded-xl bg-primary font-semibold text-primary-foreground hover:bg-primary/90 shadow-sm"
                      >
                        Book {result.specialty} Visit
                        <ArrowRight className="ml-2 size-4" />
                      </Button>
                      <span
                        className={cn(
                          "rounded-xl px-3.5 py-2.5 text-xs font-bold border text-center",
                          URGENCY_TONE[result.urgency] ??
                            "bg-muted text-muted-foreground",
                        )}
                      >
                        {result.urgency}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
      <section
        id="doctors"
        className="relative scroll-mt-24 py-20 sm:py-28 border-t border-border/60"
      >
        <div className="relative mx-auto max-w-7xl px-5 sm:px-8">
          <div className="mb-10 text-center reveal-on-scroll">
            <Badge className="rounded-full border-primary/25 bg-primary/[0.08] px-3.5 py-1 text-xs font-semibold text-primary">
              Licensed Physicians
            </Badge>
            <h2 className="mt-4 font-display text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl text-foreground">
              Meet our certified doctors
            </h2>
            <p className="mx-auto mt-4 max-w-2xl text-base text-muted-foreground">
              Connect with board-certified physicians across primary care and
              specialized medicine.
            </p>

            {/* Specialty Filter Pills */}
            <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
              {SPECIALTY_TABS.map((tab) => {
                const isActive = activeSpecialty === tab
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveSpecialty(tab)}
                    className={`rounded-full px-4 py-1.5 text-xs font-medium transition-all ${
                      isActive
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "border border-border/70 bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground"
                    }`}
                  >
                    {tab}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {isDoctorsLoading
              ? Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="animate-pulse space-y-4 overflow-hidden rounded-2xl border border-border/70 bg-card p-4"
                  >
                    <div className="aspect-square rounded-xl bg-muted" />
                    <div className="space-y-2">
                      <div className="h-4 w-2/3 rounded bg-muted" />
                      <div className="h-3 w-1/2 rounded bg-muted" />
                    </div>
                  </div>
                ))
              : filteredDoctors.map((doctor, index) => (
                  <div
                    key={doctor.name + index}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-border/80 bg-card transition-all hover:border-primary/40 hover:shadow-sm"
                  >
                    <div className="relative flex aspect-square items-center justify-center overflow-hidden bg-muted/40">
                      {doctor.image ? (
                        <Image
                          src={doctor.image}
                          alt={doctor.name}
                          unoptimized
                          fill
                          className="object-cover transition duration-300 group-hover:scale-102"
                        />
                      ) : (
                        <div className="relative flex select-none flex-col items-center gap-3 text-muted-foreground">
                          <div className="flex size-16 items-center justify-center rounded-2xl bg-primary/10 font-display text-2xl font-bold text-primary">
                            {doctor.name.replace("Dr. ", "").charAt(0)}
                          </div>
                        </div>
                      )}

                      <div className="absolute right-3 top-3 rounded-full border border-border/70 bg-background px-2.5 py-0.5 text-[11px] font-semibold text-foreground">
                        <span className="inline-block size-1.5 rounded-full bg-success mr-1.5 align-middle" />
                        Available
                      </div>
                    </div>

                    <div className="flex flex-1 flex-col justify-between p-5">
                      <div>
                        <div className="min-w-0">
                          <div className="truncate font-display text-lg font-semibold text-card-foreground">
                            {doctor.name}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="truncate text-sm text-muted-foreground">
                              {doctor.specialty}
                            </span>
                            {doctor.isVerified && (
                              <HoverCard>
                                <HoverCardTrigger className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-primary/25 bg-primary/10 px-1.5 py-px text-[11px] font-semibold text-primary cursor-pointer hover:bg-primary/20 transition">
                                  <ShieldCheck className="size-2.5" />
                                  Verified
                                </HoverCardTrigger>
                                <HoverCardContent className="w-64 p-3 space-y-1.5">
                                  <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                                    <ShieldCheck className="size-3.5 text-primary" />
                                    PRC Verified Physician
                                  </div>
                                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                                    License, PTR, and specialty board
                                    credentials verified by our clinical board.
                                  </p>
                                </HoverCardContent>
                              </HoverCard>
                            )}
                          </div>
                        </div>

                        {doctor.rating !== undefined ? (
                          <div className="mt-3 flex items-center gap-1.5 text-sm">
                            <Star className="size-4 fill-warning text-warning" />
                            <span className="font-medium text-card-foreground">
                              {doctor.rating.toFixed(1)}
                            </span>
                            <span className="text-muted-foreground text-xs">
                              ({doctor.reviews ?? 0} review
                              {doctor.reviews === 1 ? "" : "s"})
                            </span>
                          </div>
                        ) : (
                          <p className="mt-3 text-xs text-muted-foreground">
                            No ratings yet
                          </p>
                        )}
                      </div>

                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          router.push(
                            doctor.id
                              ? `/patient/appointments/book?doctorId=${doctor.id}`
                              : `/patient/appointments/book?specialty=${encodeURIComponent(doctor.specialty)}`,
                          )
                        }
                        className="mt-4 w-full rounded-xl border-border/80 font-medium transition hover:border-primary hover:bg-primary hover:text-primary-foreground"
                      >
                        Book Consultation
                      </Button>
                    </div>
                  </div>
                ))}
          </div>

          {!isDoctorsLoading && filteredDoctors.length === 0 && (
            <div className="rounded-2xl border border-border/60 bg-muted/10 p-12 text-center">
              <p className="text-sm font-medium text-foreground">
                No doctors found for "{activeSpecialty}"
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Try selecting "All" or browse other specialties.
              </p>
            </div>
          )}
        </div>
      </section>
      <section
        id="faq"
        className="relative scroll-mt-24 py-20 sm:py-24 border-t border-border/60"
      >
        <div className="mx-auto max-w-3xl px-5 sm:px-8">
          <div className="text-center reveal-on-scroll">
            <Badge className="rounded-full border-primary/25 bg-primary/[0.08] px-3.5 py-1 text-xs font-semibold text-primary">
              <MessageCircleQuestion className="mr-1.5 size-3.5" />
              Questions, answered
            </Badge>
            <h2 className="mt-4 font-display text-3xl font-bold tracking-tight sm:text-4xl text-foreground">
              Frequently Asked Questions
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-base text-muted-foreground">
              Everything you'd ask at the front desk — answered honestly, up
              front.
            </p>
          </div>

          <div
            className="mt-10 rounded-2xl border border-border/80 bg-card p-6 shadow-sm reveal-on-scroll"
            style={{ transitionDelay: "120ms" }}
          >
            <Accordion defaultValue={[FAQS[0]?.q ?? ""]}>
              {FAQS.map((faq) => (
                <AccordionItem key={faq.q} value={faq.q}>
                  <AccordionTrigger className="text-base font-semibold text-foreground hover:text-primary">
                    {faq.q}
                  </AccordionTrigger>
                  <AccordionContent className="text-sm text-muted-foreground leading-relaxed">
                    {faq.a}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>

          <div className="mt-8 text-center reveal-on-scroll">
            <Link
              href="/faq"
              className="inline-flex h-10 items-center justify-center rounded-xl px-5 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              View all FAQs in our Help Center →
            </Link>
          </div>
        </div>
      </section>
      <section
        id="security"
        className="relative py-20 sm:py-28 border-t border-border/60"
      >
        <div className="relative mx-auto max-w-7xl px-5 sm:px-8">
          <div className="mx-auto max-w-3xl text-center reveal-on-scroll">
            <Badge className="rounded-full border-primary/25 bg-primary/[0.08] px-3.5 py-1 text-xs font-semibold text-primary">
              Trust & Security
            </Badge>
            <h2 className="mt-4 font-display text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl text-foreground">
              Built for clinical privacy & compliance
            </h2>
            <p className="mt-4 text-base text-muted-foreground">
              Rigorous security standards and data protection protocols
              safeguarding every patient consultation.
            </p>
          </div>

          <div className="mx-auto mt-12 grid max-w-5xl gap-6 md:grid-cols-3 stagger-children">
            {SECURITY_FEATURES.map((item) => {
              const Icon = item.icon
              return (
                <div
                  key={item.title}
                  className="rounded-2xl border border-border/80 bg-card p-6 shadow-sm reveal-on-scroll"
                >
                  <div className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="size-5" />
                  </div>
                  <h3 className="mt-4 text-base font-bold text-card-foreground">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    {item.description}
                  </p>
                </div>
              )
            })}
          </div>
        </div>
      </section>
      <section className="relative py-20 sm:py-24 border-t border-border/60">
        <div className="relative mx-auto max-w-7xl px-5 sm:px-8">
          <div className="rounded-2xl border border-border/80 bg-card p-8 sm:p-12 text-center shadow-sm">
            <div className="relative mx-auto max-w-2xl">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3.5 py-1 text-xs font-semibold text-primary">
                <span className="size-2 rounded-full bg-primary" />
                Licensed Physicians Ready
              </span>

              <h2 className="mt-5 font-display text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl text-foreground">
                Ready to speak with a doctor?
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-muted-foreground">
                Skip the commute and the waiting room. Book your virtual
                consultation in under a minute.
              </p>

              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Button
                  size="lg"
                  onClick={() =>
                    session
                      ? router.push(workspacePath)
                      : router.push("/sign-up")
                  }
                  className="h-12 rounded-xl bg-primary px-8 text-base font-semibold text-primary-foreground shadow-sm transition-all hover:bg-primary/90"
                >
                  {session ? dashboardLabel : "Book a Consultation"}
                  <ArrowRight className="ml-2 size-4.5" />
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  onClick={() =>
                    router.push(session ? workspacePath : "/sign-in")
                  }
                  className="h-12 rounded-xl border-border/80 px-7 text-base font-medium hover:bg-muted"
                >
                  {session ? "View Appointments" : "Sign In to Account"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <Footer
        isAuthenticated={Boolean(session)}
        onCreateAccount={() => router.push("/sign-up")}
        onOpenDashboard={() => router.push(workspacePath)}
      />
    </main>
  )
}
