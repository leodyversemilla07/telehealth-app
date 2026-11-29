/// <reference types="multer" />
import {
  BadRequestException,
  Controller,
  Get,
  Post,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common"
import { FileInterceptor } from "@nestjs/platform-express"
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from "@nestjs/swagger"
import { Throttle } from "@nestjs/throttler"
import type { UserSession } from "@thallesp/nestjs-better-auth"
import { AllowAnonymous, Session } from "@thallesp/nestjs-better-auth"
import { StorageService } from "../storage/storage.service"
import { UsersService } from "./users.service"

/**
 * REST surface of the users module.
 *
 * Every JSON self-service route moved to the tRPC `users` router (profile,
 * sessions, account deletion). Only the two routes that cannot be expressed
 * as a JSON procedure stay here: the multipart avatar upload and the
 * public probe.
 */
@ApiTags("Users")
@ApiBearerAuth("session-token")
@Controller("users")
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly storage: StorageService,
  ) {}

  // ─── Avatar upload (multipart) ───────────────────────────────────────────

  @Post("me/avatar")
  @Throttle({ default: { limit: 5, ttl: 3600000 } })
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: 2 * 1024 * 1024 },
    }),
  )
  @ApiOperation({ summary: "Upload avatar image" })
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      properties: { file: { type: "string", format: "binary" } },
    },
  })
  @ApiOkResponse({ description: "Avatar uploaded successfully" })
  @ApiBadRequestResponse({ description: "No file or invalid file type" })
  @ApiUnauthorizedResponse({ description: "Not authenticated" })
  async uploadAvatar(
    @Session() session: UserSession,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException("No file provided")
    }

    const avatarMimeTypes = ["image/jpeg", "image/png", "image/webp"]
    if (!avatarMimeTypes.includes(file.mimetype)) {
      throw new BadRequestException(
        `Invalid file type for avatar. Only ${avatarMimeTypes.join(", ")} are allowed.`,
      )
    }

    if (!this.storage.validateSize(file.size)) {
      throw new BadRequestException(
        `File is too large. Max allowed size is ${this.storage.maxFileSize / 1024 / 1024}MB.`,
      )
    }

    const avatarUrl = await this.storage.uploadFile(
      session.user.id,
      file.buffer,
      file.originalname,
      file.mimetype,
    )

    return this.usersService.updateProfile(
      session.user.id,
      session.user.id,
      session.user.role as "PATIENT" | "DOCTOR" | "ADMIN",
      { image: avatarUrl },
    )
  }

  // ─── Public ───────────────────────────────────────────────────────────────

  @Get("public")
  @AllowAnonymous()
  @ApiOperation({ summary: "Public health-check endpoint (no auth)" })
  @ApiOkResponse({ description: "Public endpoint response" })
  async publicRoute(): Promise<{ message: string }> {
    return { message: "Public endpoint" }
  }
}
