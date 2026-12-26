#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/0fd0e4e8bff0b579f6738cfa893024976620c49216073c737781dc476af80177/contract';
import endContract from '../../snapshots/0fd0e4e8bff0b579f6738cfa893024976620c49216073c737781dc476af80177/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  fn,
  lit,
  primaryKey,
  rawSql,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<never, End> {
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createSchema({ schema: 'public' }),
      // `btree_gist` backs the exclusion constraints carried below as rawSql
      // steps; neither the extension nor the constraints are expressible in
      // the Prisma 8 contract, so they live only in this migration.
      rawSql({
        id: 'extension.btree_gist',
        label: 'Create extension "btree_gist"',
        operationClass: 'additive',
        target: {
          id: 'postgres',
          details: { objectType: 'dependency', name: 'btree_gist' },
        },
        precheck: [
          {
            description: 'verify extension "btree_gist" is not installed',
            sql: 'SELECT NOT EXISTS (SELECT 1 FROM "pg_extension" WHERE "extname" = $1) AS "result"',
            params: ['btree_gist'],
            expectation: { expects: 'absent', object: 'extension "btree_gist"' },
          },
        ],
        execute: [
          {
            description: 'create extension "btree_gist"',
            sql: 'CREATE EXTENSION IF NOT EXISTS "btree_gist"',
            params: [],
          },
        ],
        postcheck: [
          {
            description: 'confirm extension "btree_gist" is installed',
            sql: 'SELECT EXISTS (SELECT 1 FROM "pg_extension" WHERE "extname" = $1) AS "result"',
            params: ['btree_gist'],
            expectation: { expects: 'present', object: 'extension "btree_gist"' },
          },
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'AppointmentStatus',
        members: ['BOOKED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'DocumentType',
        members: ['LAB_RESULT', 'PRESCRIPTION', 'IMAGING', 'OTHER'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'Language',
        members: ['FILIPINO', 'ENGLISH'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'NotificationType',
        members: [
          'APPOINTMENT_REMINDER',
          'APPOINTMENT_CONFIRMATION',
          'APPOINTMENT_CANCELLED',
          'NEW_MESSAGE',
          'SCHEDULE_UPDATED',
          'SYSTEM',
        ],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'PaymentStatus',
        members: ['PENDING', 'PAID', 'FAILED', 'REFUNDED', 'CANCELLED'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'Role',
        members: ['PATIENT', 'DOCTOR', 'ADMIN'],
      }),
      this.createNativeEnumType({
        schema: 'public',
        typeName: 'VisitType',
        members: ['VIDEO', 'PHONE', 'IN_PERSON'],
      }),
      this.createTable({
        schema: 'public',
        table: 'User',
        columns: [
          col('banExpires', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('banReason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('banned', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('email', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('emailVerified', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('failedLoginAttempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('firstName', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('image', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('lastName', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('lockoutUntil', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('middleName', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('mobile', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('mobileVerified', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('name', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('preferredLang', '"Language"', {
            notNull: true,
            default: lit('FILIPINO'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'Language' } },
          }),
          col('privacyPolicyAcceptedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('privacyPolicyVersion', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('role', '"Role"', {
            notNull: true,
            default: lit('PATIENT'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'Role' } },
          }),
          col('twoFactorBackupCodes', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('twoFactorEnabled', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('twoFactorSecret', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'accounts',
        columns: [
          col('accessToken', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('accessTokenExpiresAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('accountId', 'text', {
            notNull: true,
            default: lit(''),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('idToken', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('password', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('providerId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('refreshToken', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('refreshTokenExpiresAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('scope', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'appointments',
        columns: [
          col('call_metadata', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('doctorId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('endTime', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('notes', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('patientId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('reminder_sent_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('roomUrl', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('scheduleId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('startTime', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', '"AppointmentStatus"', {
            notNull: true,
            default: lit('BOOKED'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'AppointmentStatus' } },
          }),
          col('symptoms', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('type', '"VisitType"', {
            notNull: true,
            default: lit('VIDEO'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'VisitType' } },
          }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'audit_logs',
        columns: [
          col('action', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('actorEmail', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('actorId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('targetEmail', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('targetId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('timestamp', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'availability_schedules',
        columns: [
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('doctorId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('friday', 'text', {
            notNull: true,
            default: lit('[]'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('monday', 'text', {
            notNull: true,
            default: lit('[]'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('saturday', 'text', {
            notNull: true,
            default: lit('[]'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('slotDuration', 'int4', {
            notNull: true,
            default: lit(30),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('sunday', 'text', {
            notNull: true,
            default: lit('[]'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('thursday', 'text', {
            notNull: true,
            default: lit('[]'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('tuesday', 'text', {
            notNull: true,
            default: lit('[]'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('wednesday', 'text', {
            notNull: true,
            default: lit('[]'),
            codecRef: { codecId: 'pg/text@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'chat_messages',
        columns: [
          col('appointmentId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('content', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('isRead', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('receiverId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('senderId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'consent_logs',
        columns: [
          col('appointmentId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('consentType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('granted', 'bool', { notNull: true, codecRef: { codecId: 'pg/bool@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ipAddress', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('policyVersion', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'consultations',
        columns: [
          col('appointmentId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('diagnosis', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('doctorNotes', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('patientNotes', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('plan', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'doctor_profiles',
        columns: [
          col('bio', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('clinicAddress', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('isApproved', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('isVerified', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('pdeaS2Expiry', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('pdeaS2License', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('philhealthAccreditation', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('prcLicenseExpiry', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('prcLicenseNumber', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('pricePerVisit', 'numeric(10,2)', {
            notNull: true,
            codecRef: {
              codecId: 'pg/numeric-bignumber@1',
              typeParams: { precision: 10, scale: 2 },
            },
          }),
          col('rejectionReason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('specialty', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('verifiedAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'medical_documents',
        columns: [
          col('appointmentId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('fileName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('mimeType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('patientId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('sizeBytes', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('storageKey', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('type', '"DocumentType"', {
            notNull: true,
            default: lit('OTHER'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'DocumentType' } },
          }),
          col('uploadedById', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'notification_preferences',
        columns: [
          col('appointmentCancelled', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('appointmentConfirmation', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('appointmentReminder', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('newMessage', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('pushEnabled', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('scheduleUpdated', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('system', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'notifications',
        columns: [
          col('body', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('isRead', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('readAt', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('type', '"NotificationType"', {
            notNull: true,
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'NotificationType' } },
          }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'patient_profiles',
        columns: [
          col('address', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('dob', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('height', 'float8', { codecRef: { codecId: 'pg/float8@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('medicalHistory', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('philhealthNumber', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('phone', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('sex', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('weight', 'float8', { codecRef: { codecId: 'pg/float8@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'payments',
        columns: [
          col('amount', 'numeric(10,2)', {
            notNull: true,
            codecRef: {
              codecId: 'pg/numeric-bignumber@1',
              typeParams: { precision: 10, scale: 2 },
            },
          }),
          col('appointmentId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('checkout_url', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('currency', 'text', {
            notNull: true,
            default: lit('PHP'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('failure_reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('last_event_id', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('metadata', 'jsonb', { codecRef: { codecId: 'pg/jsonb@1' } }),
          col('paid_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('patientId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('provider', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('provider_reference', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('reference', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('refunded_at', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('status', '"PaymentStatus"', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/enum@1', typeParams: { typeName: 'PaymentStatus' } },
          }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'prescriptions',
        columns: [
          col('consultationId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('dosage', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('duration', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('frequency', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('instructions', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('medicationName', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'push_subscriptions',
        columns: [
          col('auth', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('endpoint', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('p256dh', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('userAgent', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'reviews',
        columns: [
          col('appointmentId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('comment', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('doctorId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('patientId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('rating', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'security_alerts',
        columns: [
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ipAddress', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('message', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('read', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('title', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('userAgent', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'sessions',
        columns: [
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('expiresAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('ipAddress', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('token', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('userAgent', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'time_offs',
        columns: [
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('endDate', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('scheduleId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('startDate', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'twoFactor',
        columns: [
          col('backupCodes', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('failedVerificationCount', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('lockedUntil', 'timestamp(3)', {
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('secret', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('userId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('verified', 'bool', {
            notNull: true,
            default: lit(false),
            codecRef: { codecId: 'pg/bool@1' },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'verifications',
        columns: [
          col('createdAt', 'timestamp(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('expiresAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('identifier', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamp(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamp-date@1', typeParams: { precision: 3 } },
          }),
          col('value', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createIndex({
        schema: 'public',
        table: 'User',
        index: 'User_email_key',
        columns: ['email'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'User',
        index: 'User_mobile_key',
        columns: ['mobile'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'accounts',
        index: 'accounts_providerId_idx',
        columns: ['providerId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'accounts',
        index: 'accounts_userId_idx',
        columns: ['userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'appointments',
        index: 'appointments_doctorId_idx',
        columns: ['doctorId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'appointments',
        index: 'appointments_doctorId_status_startTime_idx',
        columns: ['doctorId', 'status', 'startTime'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'appointments',
        index: 'appointments_patientId_idx',
        columns: ['patientId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'appointments',
        index: 'appointments_startTime_idx',
        columns: ['startTime'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'audit_logs',
        index: 'audit_logs_action_idx',
        columns: ['action'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'audit_logs',
        index: 'audit_logs_actorId_idx',
        columns: ['actorId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'audit_logs',
        index: 'audit_logs_timestamp_idx',
        columns: ['timestamp'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'availability_schedules',
        index: 'availability_schedules_doctorId_key',
        columns: ['doctorId'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_messages',
        index: 'chat_messages_appointmentId_idx',
        columns: ['appointmentId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_messages',
        index: 'chat_messages_createdAt_idx',
        columns: ['createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_messages',
        index: 'chat_messages_receiverId_idx',
        columns: ['receiverId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_messages',
        index: 'chat_messages_senderId_idx',
        columns: ['senderId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'chat_messages',
        index: 'chat_messages_senderId_receiverId_idx',
        columns: ['senderId', 'receiverId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'consent_logs',
        index: 'consent_logs_appointmentId_idx',
        columns: ['appointmentId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'consent_logs',
        index: 'consent_logs_consentType_idx',
        columns: ['consentType'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'consent_logs',
        index: 'consent_logs_userId_idx',
        columns: ['userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'consultations',
        index: 'consultations_appointmentId_key',
        columns: ['appointmentId'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'doctor_profiles',
        index: 'doctor_profiles_prcLicenseNumber_key',
        columns: ['prcLicenseNumber'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'doctor_profiles',
        index: 'doctor_profiles_userId_key',
        columns: ['userId'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'medical_documents',
        index: 'medical_documents_appointmentId_idx',
        columns: ['appointmentId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'medical_documents',
        index: 'medical_documents_patientId_idx',
        columns: ['patientId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'medical_documents',
        index: 'medical_documents_storageKey_key',
        columns: ['storageKey'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'notification_preferences',
        index: 'notification_preferences_userId_key',
        columns: ['userId'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'notifications',
        index: 'notifications_userId_idx',
        columns: ['userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'patient_profiles',
        index: 'patient_profiles_userId_key',
        columns: ['userId'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'payments',
        index: 'payments_appointmentId_idx',
        columns: ['appointmentId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'payments',
        index: 'payments_patientId_idx',
        columns: ['patientId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'payments',
        index: 'payments_provider_idx',
        columns: ['provider'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'payments',
        index: 'payments_provider_reference_key',
        columns: ['provider_reference'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'payments',
        index: 'payments_reference_key',
        columns: ['reference'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'payments',
        index: 'payments_status_idx',
        columns: ['status'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'prescriptions',
        index: 'prescriptions_consultationId_idx',
        columns: ['consultationId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'push_subscriptions',
        index: 'push_subscriptions_endpoint_key',
        columns: ['endpoint'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'push_subscriptions',
        index: 'push_subscriptions_userId_idx',
        columns: ['userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'reviews',
        index: 'reviews_createdAt_idx',
        columns: ['createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'reviews',
        index: 'reviews_doctorId_idx',
        columns: ['doctorId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'reviews',
        index: 'reviews_patientId_appointmentId_key',
        columns: ['patientId', 'appointmentId'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'security_alerts',
        index: 'security_alerts_userId_idx',
        columns: ['userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'sessions',
        index: 'sessions_token_key',
        columns: ['token'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'sessions',
        index: 'sessions_userId_idx',
        columns: ['userId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'time_offs',
        index: 'time_offs_scheduleId_idx',
        columns: ['scheduleId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'twoFactor',
        index: 'twoFactor_userId_key',
        columns: ['userId'],
        extras: { unique: true },
      }),
      this.createIndex({
        schema: 'public',
        table: 'verifications',
        index: 'verifications_identifier_idx',
        columns: ['identifier'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'accounts',
        foreignKey: {
          name: 'accounts_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'appointments',
        foreignKey: {
          name: 'appointments_doctorId_fkey',
          columns: ['doctorId'],
          references: { schema: 'public', table: 'doctor_profiles', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'appointments',
        foreignKey: {
          name: 'appointments_patientId_fkey',
          columns: ['patientId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'appointments',
        foreignKey: {
          name: 'appointments_scheduleId_fkey',
          columns: ['scheduleId'],
          references: { schema: 'public', table: 'availability_schedules', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'availability_schedules',
        foreignKey: {
          name: 'availability_schedules_doctorId_fkey',
          columns: ['doctorId'],
          references: { schema: 'public', table: 'doctor_profiles', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'chat_messages',
        foreignKey: {
          name: 'chat_messages_appointmentId_fkey',
          columns: ['appointmentId'],
          references: { schema: 'public', table: 'appointments', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'chat_messages',
        foreignKey: {
          name: 'chat_messages_receiverId_fkey',
          columns: ['receiverId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'chat_messages',
        foreignKey: {
          name: 'chat_messages_senderId_fkey',
          columns: ['senderId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'consent_logs',
        foreignKey: {
          name: 'consent_logs_appointmentId_fkey',
          columns: ['appointmentId'],
          references: { schema: 'public', table: 'appointments', columns: ['id'] },
          onDelete: 'setNull',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'consent_logs',
        foreignKey: {
          name: 'consent_logs_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'consultations',
        foreignKey: {
          name: 'consultations_appointmentId_fkey',
          columns: ['appointmentId'],
          references: { schema: 'public', table: 'appointments', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'doctor_profiles',
        foreignKey: {
          name: 'doctor_profiles_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'medical_documents',
        foreignKey: {
          name: 'medical_documents_appointmentId_fkey',
          columns: ['appointmentId'],
          references: { schema: 'public', table: 'appointments', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'notification_preferences',
        foreignKey: {
          name: 'notification_preferences_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'notifications',
        foreignKey: {
          name: 'notifications_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'patient_profiles',
        foreignKey: {
          name: 'patient_profiles_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'payments',
        foreignKey: {
          name: 'payments_appointmentId_fkey',
          columns: ['appointmentId'],
          references: { schema: 'public', table: 'appointments', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'payments',
        foreignKey: {
          name: 'payments_patientId_fkey',
          columns: ['patientId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'prescriptions',
        foreignKey: {
          name: 'prescriptions_consultationId_fkey',
          columns: ['consultationId'],
          references: { schema: 'public', table: 'consultations', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'push_subscriptions',
        foreignKey: {
          name: 'push_subscriptions_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'reviews',
        foreignKey: {
          name: 'reviews_doctorId_fkey',
          columns: ['doctorId'],
          references: { schema: 'public', table: 'doctor_profiles', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'reviews',
        foreignKey: {
          name: 'reviews_patientId_fkey',
          columns: ['patientId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'reviews',
        foreignKey: {
          name: 'reviews_appointmentId_fkey',
          columns: ['appointmentId'],
          references: { schema: 'public', table: 'appointments', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'security_alerts',
        foreignKey: {
          name: 'security_alerts_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'sessions',
        foreignKey: {
          name: 'sessions_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'time_offs',
        foreignKey: {
          name: 'time_offs_scheduleId_fkey',
          columns: ['scheduleId'],
          references: { schema: 'public', table: 'availability_schedules', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'twoFactor',
        foreignKey: {
          name: 'twoFactor_userId_fkey',
          columns: ['userId'],
          references: { schema: 'public', table: 'User', columns: ['id'] },
          onDelete: 'cascade',
          onUpdate: 'cascade',
        },
      }),
      // Custom PostgreSQL objects that Prisma 8's contract cannot declare:
      // non-overlapping appointment and time-off range constraints. Ported
      // verbatim from the Prisma 7 migrations so the database keeps enforcing
      // F-APPT-04 at the constraint boundary.
      rawSql({
        id: 'rawSql.appointments_doctor_active_time_excl',
        label: 'Add exclusion constraint "appointments_doctor_active_time_excl" on "appointments"',
        operationClass: 'additive',
        target: {
          id: 'postgres',
          details: {
            schema: 'public',
            objectType: 'checkConstraint',
            name: 'appointments_doctor_active_time_excl',
            table: 'appointments',
          },
        },
        precheck: [
          {
            description: 'ensure constraint "appointments_doctor_active_time_excl" does not exist',
            sql: 'SELECT NOT EXISTS (SELECT 1 FROM "pg_constraint" AS "c" INNER JOIN "pg_namespace" AS "n" ON "n"."oid" = "c"."connamespace" WHERE "c"."conname" = $1 AND "n"."nspname" = $2 AND "c"."conrelid" = to_regclass($3)) AS "result"',
            params: [
              'appointments_doctor_active_time_excl',
              'public',
              '"public"."appointments"',
            ],
            expectation: {
              expects: 'absent',
              object: 'constraint "appointments_doctor_active_time_excl" on "appointments"',
            },
          },
        ],
        execute: [
          {
            description: 'add exclusion constraint "appointments_doctor_active_time_excl"',
            sql: 'ALTER TABLE "public"."appointments" ADD CONSTRAINT "appointments_doctor_active_time_excl" EXCLUDE USING gist ("doctorId" WITH =, tsrange("startTime", "endTime", \'[)\') WITH &&) WHERE ("status" IN (\'BOOKED\', \'CONFIRMED\', \'IN_PROGRESS\'))',
            params: [],
          },
        ],
        postcheck: [
          {
            description:
              'verify exclusion constraint "appointments_doctor_active_time_excl" exists on "appointments"',
            sql: 'SELECT EXISTS (SELECT 1 FROM "pg_constraint" AS "c" INNER JOIN "pg_namespace" AS "n" ON "n"."oid" = "c"."connamespace" WHERE "c"."conname" = $1 AND "n"."nspname" = $2 AND "c"."conrelid" = to_regclass($3) AND "c"."contype" = $4) AS "result"',
            params: [
              'appointments_doctor_active_time_excl',
              'public',
              '"public"."appointments"',
              'x',
            ],
            expectation: {
              expects: 'present',
              object: 'constraint "appointments_doctor_active_time_excl" on "appointments"',
            },
          },
        ],
      }),
      // The range exclusion constraint supersedes this partial unique index
      // from the Prisma 7 history. Fresh Prisma 8 databases never create it;
      // the step is a no-op there because the postcheck already holds.
      rawSql({
        id: 'rawSql.appointments_doctor_start_unique_active.drop',
        label: 'Drop superseded index "appointments_doctor_start_unique_active"',
        operationClass: 'destructive',
        target: {
          id: 'postgres',
          details: {
            schema: 'public',
            objectType: 'index',
            name: 'appointments_doctor_start_unique_active',
            table: 'appointments',
          },
        },
        precheck: [
          {
            description: 'verify index "appointments_doctor_start_unique_active" exists',
            sql: 'SELECT (to_regclass($1)) IS NOT NULL AS "result"',
            params: ['"public"."appointments_doctor_start_unique_active"'],
            expectation: {
              expects: 'present',
              object: 'index "appointments_doctor_start_unique_active"',
            },
          },
        ],
        execute: [
          {
            description: 'drop index "appointments_doctor_start_unique_active"',
            sql: 'DROP INDEX IF EXISTS "public"."appointments_doctor_start_unique_active"',
            params: [],
          },
        ],
        postcheck: [
          {
            description: 'confirm index "appointments_doctor_start_unique_active" does not exist',
            sql: 'SELECT (to_regclass($1)) IS NULL AS "result"',
            params: ['"public"."appointments_doctor_start_unique_active"'],
            expectation: {
              expects: 'absent',
              object: 'index "appointments_doctor_start_unique_active"',
            },
          },
        ],
      }),
      rawSql({
        id: 'rawSql.time_offs_schedule_time_excl',
        label: 'Add exclusion constraint "time_offs_schedule_time_excl" on "time_offs"',
        operationClass: 'additive',
        target: {
          id: 'postgres',
          details: {
            schema: 'public',
            objectType: 'checkConstraint',
            name: 'time_offs_schedule_time_excl',
            table: 'time_offs',
          },
        },
        precheck: [
          {
            description: 'ensure constraint "time_offs_schedule_time_excl" does not exist',
            sql: 'SELECT NOT EXISTS (SELECT 1 FROM "pg_constraint" AS "c" INNER JOIN "pg_namespace" AS "n" ON "n"."oid" = "c"."connamespace" WHERE "c"."conname" = $1 AND "n"."nspname" = $2 AND "c"."conrelid" = to_regclass($3)) AS "result"',
            params: ['time_offs_schedule_time_excl', 'public', '"public"."time_offs"'],
            expectation: {
              expects: 'absent',
              object: 'constraint "time_offs_schedule_time_excl" on "time_offs"',
            },
          },
        ],
        execute: [
          {
            description: 'add exclusion constraint "time_offs_schedule_time_excl"',
            sql: 'ALTER TABLE "public"."time_offs" ADD CONSTRAINT "time_offs_schedule_time_excl" EXCLUDE USING gist ("scheduleId" WITH =, tsrange("startDate", "endDate", \'[)\') WITH &&)',
            params: [],
          },
        ],
        postcheck: [
          {
            description:
              'verify exclusion constraint "time_offs_schedule_time_excl" exists on "time_offs"',
            sql: 'SELECT EXISTS (SELECT 1 FROM "pg_constraint" AS "c" INNER JOIN "pg_namespace" AS "n" ON "n"."oid" = "c"."connamespace" WHERE "c"."conname" = $1 AND "n"."nspname" = $2 AND "c"."conrelid" = to_regclass($3) AND "c"."contype" = $4) AS "result"',
            params: ['time_offs_schedule_time_excl', 'public', '"public"."time_offs"', 'x'],
            expectation: {
              expects: 'present',
              object: 'constraint "time_offs_schedule_time_excl" on "time_offs"',
            },
          },
        ],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
