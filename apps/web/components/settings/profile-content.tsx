"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Button } from "@workspace/ui/components/button"
import { DatePicker } from "@workspace/ui/components/date-picker"
import { Field, FieldLabel } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { Separator } from "@workspace/ui/components/separator"
import { Spinner } from "@workspace/ui/components/spinner"
import { toast } from "@workspace/ui/components/toast"
import { Camera, Save } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useFormDirty, useUnsavedChanges } from "@/hooks/use-unsaved-changes"
import { useUpdateMyProfile } from "@/hooks/use-users"
import { apiClient } from "@/lib/api-client"
import { authClient } from "@/lib/auth-client"
import { toDate } from "@/lib/dates"
import { useTRPC } from "@/lib/trpc/client"

const AVATAR_PRESETS = [
  {
    name: "Sophia",
    url: "https://api.dicebear.com/7.x/avataaars/svg?seed=Sophia",
  },
  {
    name: "Felix",
    url: "https://api.dicebear.com/7.x/avataaars/svg?seed=Felix",
  },
  {
    name: "Aneka",
    url: "https://api.dicebear.com/7.x/avataaars/svg?seed=Aneka",
  },
  { name: "Robo", url: "https://api.dicebear.com/7.x/bottts/svg?seed=Robo" },
  { name: "Geo", url: "https://api.dicebear.com/7.x/identicon/svg?seed=Geo" },
  {
    name: "Emoji",
    url: "https://api.dicebear.com/7.x/fun-emoji/svg?seed=Happy",
  },
]

export function ProfileContent() {
  const queryClient = useQueryClient()
  const trpc = useTRPC()
  const { data: session, refetch } = authClient.useSession()
  const [firstName, setFirstName] = useState("")
  const [middleName, setMiddleName] = useState("")
  const [lastName, setLastName] = useState("")
  const [imageUrl, setImageUrl] = useState("")
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dob, setDob] = useState("")
  const [sex, setSex] = useState("")
  const [phone, setPhone] = useState("")
  const [address, setAddress] = useState("")
  const [philhealthNumber, setPhilhealthNumber] = useState("")

  // Track initial values for unsaved changes detection
  const [initialValues, setInitialValues] = useState<Record<string, unknown>>(
    {},
  )
  const currentValues = {
    firstName,
    middleName,
    lastName,
    imageUrl,
    dob,
    sex,
    phone,
    address,
    philhealthNumber,
  }
  const isDirty = useFormDirty(initialValues, currentValues)
  useUnsavedChanges(isDirty)

  const { data: profile } = useQuery({
    ...trpc.patients.me.queryOptions(),
    select: (data) => ({
      dob: data.dob,
      sex: data.sex,
      phone: data.phone,
      address: data.address,
      philhealthNumber: data.philhealthNumber,
    }),
  })

  useEffect(() => {
    if (profile) {
      if (profile.dob) {
        const d = toDate(profile, "dob")
        if (!Number.isNaN(d.getTime())) {
          setDob(d.toISOString().split("T")[0] ?? "")
        }
      }
      setSex(profile.sex ?? "")
      setPhone(profile.phone ?? "")
      setAddress(profile.address ?? "")
      setPhilhealthNumber(profile.philhealthNumber ?? "")
    }
  }, [profile])

  useEffect(() => {
    if (session?.user) {
      const u = session.user as {
        name?: string
        firstName?: string
        middleName?: string
        lastName?: string
        image?: string
      }
      setFirstName(u.firstName ?? "")
      setMiddleName(u.middleName ?? "")
      setLastName(u.lastName ?? "")
      setImageUrl(u.image ?? "")
    }
  }, [session])

  // Store initial values after both profile and session load
  useEffect(() => {
    if (profile !== undefined || session?.user) {
      const u = session?.user as
        | {
            name?: string
            firstName?: string
            middleName?: string
            lastName?: string
            image?: string
          }
        | undefined
      setInitialValues({
        firstName: u?.firstName ?? "",
        middleName: u?.middleName ?? "",
        lastName: u?.lastName ?? "",
        imageUrl: u?.image ?? "",
        dob: profile?.dob
          ? (() => {
              const d = toDate(profile, "dob")
              return Number.isNaN(d.getTime())
                ? ""
                : d.toISOString().split("T")[0]
            })()
          : "",
        sex: profile?.sex ?? "",
        phone: profile?.phone ?? "",
        address: profile?.address ?? "",
        philhealthNumber: profile?.philhealthNumber ?? "",
      })
    }
  }, [profile, session])

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  const profileMutation = useUpdateMyProfile()

  const handleProfileSaved = () => {
    toast.add({ title: "Profile updated!", type: "success" })
    setInitialValues((prev) => ({
      ...prev,
      firstName,
      middleName,
      lastName,
      imageUrl,
    }))
    refetch()
  }

  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData()
      formData.append("file", file)
      return apiClient.post<{ image?: string }>("/users/me/avatar", formData)
    },
    onSuccess: (data) => {
      setImageUrl(data.image ?? "")
      setPreviewUrl(null)
      toast.add({ title: "Avatar uploaded!", type: "success" })
      refetch()
    },
    onError: (err: { message?: string }) => {
      setPreviewUrl(null)
      toast.add({ title: err.message || "Upload failed", type: "error" })
    },
  })

  const patientMutation = useMutation({
    ...trpc.patients.updateMe.mutationOptions(),
    onSuccess: () => {
      toast.add({ title: "Personal details saved!", type: "success" })
      setInitialValues((prev) => ({
        ...prev,
        dob,
        sex,
        phone,
        address,
        philhealthNumber,
      }))
      queryClient.invalidateQueries({ queryKey: trpc.patients.me.queryKey() })
    },
    onError: (err) =>
      toast.add({ title: err.message || "Failed", type: "error" }),
  })

  function handleUpload(file: File) {
    const allowed = ["image/jpeg", "image/png", "image/webp"]
    if (!allowed.includes(file.type)) {
      toast.add({ title: "Only JPEG, PNG, WEBP allowed", type: "error" })
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.add({ title: "Max 2MB", type: "error" })
      return
    }
    setPreviewUrl(URL.createObjectURL(file))
    uploadMutation.mutate(file)
  }

  const user = session?.user as { email: string; role?: string } | undefined

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Profile</h2>
        <p className="text-sm text-muted-foreground">
          Update your name, photo, and personal details
        </p>
      </div>

      <div className="space-y-4">
        {/* Avatar */}
        <div className="flex items-center gap-4">
          {/* The file input is a sibling of the button, not a child: nesting a
              form control inside a button makes the control unreachable by
              keyboard and is an axe "nested-interactive" violation. */}
          <input
            type="file"
            ref={fileInputRef}
            className="hidden"
            aria-label="Choose a profile photo"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) handleUpload(f)
            }}
            accept="image/jpeg,image/png,image/webp"
          />
          <Button
            variant="outline"
            size="icon"
            type="button"
            aria-label="Upload profile photo"
            onClick={() => fileInputRef.current?.click()}
            className="relative h-16 w-16 overflow-hidden rounded-full border-2 border-border p-0 hover:border-primary/50"
          >
            {previewUrl || imageUrl ? (
              // biome-ignore lint/performance/noImgElement: Avatar previews can be blob URLs, which next/image does not optimize.
              <img
                src={previewUrl || imageUrl}
                alt="Avatar"
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="text-lg font-bold text-muted-foreground uppercase">
                {firstName?.[0] || lastName?.[0] || user?.email?.[0] || "?"}
              </span>
            )}
            <div className="absolute inset-0 bg-black/50 opacity-0 hover:opacity-100 flex items-center justify-center transition-opacity">
              <Camera className="h-4 w-4 text-white" />
            </div>
            {uploadMutation.isPending && (
              <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                <Spinner className="h-4 w-4 text-white" />
              </div>
            )}
          </Button>
          <div className="text-sm">
            <p className="font-medium">{user?.email}</p>
            <p className="text-muted-foreground text-xs">
              Click to upload a photo
            </p>
          </div>
        </div>

        {/* Presets */}
        <div className="flex gap-2">
          {AVATAR_PRESETS.map((preset) => (
            <Button
              key={preset.name}
              type="button"
              variant="outline"
              size="icon"
              onClick={() => {
                setImageUrl(preset.url)
                profileMutation.mutate(
                  {
                    firstName,
                    middleName,
                    lastName,
                    image: preset.url,
                  },
                  { onSuccess: handleProfileSaved },
                )
              }}
              className={`h-10 w-10 rounded-full border-2 overflow-hidden hover:scale-110 transition-transform ${
                imageUrl === preset.url
                  ? "border-primary ring-2 ring-primary/20"
                  : "border-border"
              }`}
            >
              {/* biome-ignore lint/performance/noImgElement: Preset avatar assets are tiny fixed-size images. */}
              <img
                src={preset.url}
                alt={preset.name}
                className="h-full w-full object-contain"
              />
            </Button>
          ))}
        </div>

        {/* Name Fields */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-2">
            <Label htmlFor="firstName">First Name</Label>
            <Input
              id="firstName"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="First"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="middleName">Middle Name</Label>
            <Input
              id="middleName"
              value={middleName}
              onChange={(e) => setMiddleName(e.target.value)}
              placeholder="Middle (optional)"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="lastName">Last Name</Label>
            <Input
              id="lastName"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              placeholder="Last"
            />
          </div>
        </div>

        <Button
          onClick={() =>
            profileMutation.mutate(
              {
                firstName,
                middleName,
                lastName,
                image: imageUrl || undefined,
              },
              { onSuccess: handleProfileSaved },
            )
          }
          disabled={profileMutation.isPending}
        >
          {profileMutation.isPending ? (
            <Spinner className="mr-2 h-4 w-4" />
          ) : (
            <Save className="mr-2 h-4 w-4" />
          )}
          Save
        </Button>
      </div>

      <Separator />

      {/* Personal Details */}
      <div className="space-y-4">
        <p className="text-sm font-medium text-muted-foreground">
          Personal Details
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="dob">Birthday</Label>
            <DatePicker
              id="dob"
              value={dob}
              onChange={(val) => setDob(val)}
              max={new Date().toISOString().split("T")[0]}
              fromYear={1920}
              placeholder="Select birthday"
            />
          </div>
          <Field>
            <FieldLabel htmlFor="sex">Sex</FieldLabel>
            <Select value={sex} onValueChange={(v) => setSex(v ?? "")}>
              <SelectTrigger id="sex">
                <SelectValue placeholder="Select">
                  {sex
                    ? sex === "male"
                      ? "Male"
                      : sex === "female"
                        ? "Female"
                        : "Other"
                    : null}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="male">Male</SelectItem>
                  <SelectItem value="female">Female</SelectItem>
                  <SelectItem value="other">Other</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </div>
      </div>

      <Separator />

      {/* Contact Details */}
      <div className="space-y-4">
        <p className="text-sm font-medium text-muted-foreground">
          Contact Details
        </p>

        <div className="space-y-2">
          <Label htmlFor="phone">Phone Number</Label>
          <Input
            id="phone"
            type="tel"
            placeholder="e.g. +63 917 123 4567"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="address">Address</Label>
          <Input
            id="address"
            placeholder="e.g. 123 Medical Plaza, Makati City"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="philhealth">PhilHealth Number</Label>
          <Input
            id="philhealth"
            placeholder="e.g. 12-3456789012"
            value={philhealthNumber}
            onChange={(e) => setPhilhealthNumber(e.target.value)}
          />
        </div>

        <Button
          onClick={() =>
            patientMutation.mutate({
              dob: dob || undefined,
              sex: sex || undefined,
              phone: phone || undefined,
              address: address || undefined,
              philhealthNumber: philhealthNumber || undefined,
            })
          }
          disabled={patientMutation.isPending}
        >
          {patientMutation.isPending ? (
            <Spinner className="mr-2 h-4 w-4" />
          ) : (
            <Save className="mr-2 h-4 w-4" />
          )}
          Save Personal Details
        </Button>
      </div>
    </div>
  )
}
