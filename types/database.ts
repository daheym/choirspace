export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type RehearsalType = "regular" | "extra" | "dress" | "sectional";
export type AudienceScope = "all" | "selected";
export type MemberStatus = "pending" | "active" | "inactive" | "rejected" | "blocked";
export type UserRole = "member" | "guest" | "admin";
export type OrganizationRole = "owner" | UserRole;
export type EnsembleStatus = "active" | "archived";
export type OnboardingMethod = "self_signup" | "admin_invite" | "admin_created";
export type AccountSetupStatus =
  | "ready"
  | "invited"
  | "setup_required"
  | "delivery_failed";
export type InvitationDeliveryKind = "invite" | "magiclink" | "recovery";
export type InvitationDeliveryStatus = "preparing" | "sent" | "failed";
export type StorageResourceKind =
  | "piece_file"
  | "piece_reference_recording"
  | "learning_resource_pdf"
  | "learning_resource_musicxml"
  | "learning_resource_audio"
  | "concert_recording";
export type CalendarEventType =
  | "other"
  | "workshop"
  | "sectional"
  | "social"
  | "recording"
  | "deadline"
  | "meeting"
  | "tour"
  | "admin";
export type CalendarEventVisibility = "members" | "admins";

type ManualDatabase = {
  public: {
    Tables: {
      practice_assignment_retention_policy: {
        Row: { ensemble_id: string; member_visible_days: number; completed_visible_days: number; guided_practice_days: number; delete_after_days: number | null };
        Insert: { ensemble_id: string; member_visible_days?: number; completed_visible_days?: number; guided_practice_days?: number; delete_after_days?: number | null };
        Update: { member_visible_days?: number; completed_visible_days?: number; guided_practice_days?: number; delete_after_days?: number | null };
        Relationships: [{ foreignKeyName: "practice_assignment_retention_policy_ensemble_fkey"; columns: ["ensemble_id"]; isOneToOne: true; referencedRelation: "ensembles"; referencedColumns: ["id"] }];
      };
      bulk_member_operations: {
        Row: { id: string; actor_membership_id: string; rows: Json; created_at: string; lease_id: string | null; lease_until: string };
        Insert: { id: string; actor_membership_id: string; rows: Json; created_at?: string };
        Update: { rows?: Json; lease_id?: string | null; lease_until?: string };
        Relationships: [];
      };
      bulk_member_operation_rows: {
        Row: { operation_id: string; row_id: string; email_normalized: string; status: string; message: string | null; updated_at: string };
        Insert: { operation_id: string; row_id: string; email_normalized: string; status: string; message?: string | null; updated_at?: string };
        Update: { status?: string; message?: string | null; updated_at?: string };
        Relationships: [];
      };
      choir: {
        Row: {
          admins_can_manage_admins: boolean;
          id: string;
          slug: string;
          name: string;
          status: "active";
          created_at: string;
          updated_at: string;
        };
        Insert: {
          admins_can_manage_admins?: boolean;
          id: string;
          slug: string;
          name: string;
          status?: "active";
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          admins_can_manage_admins?: boolean;
          slug?: string;
          name?: string;
          status?: "active";
          updated_at?: string;
        };
        Relationships: [];
      };
      organization_memberships: {
        Row: {
          id: string;
          user_id: string;
          email_normalized: string | null;
          display_name: string | null;
          role: OrganizationRole;
          status: MemberStatus;
          voice_group_id: string | null;
          show_in_voice_group: boolean;
          guest_can_view_sheet_music: boolean;
          guest_access_expires_at: string | null;
          approved_at: string | null;
          approved_by: string | null;
          deactivated_at: string | null;
          deactivated_by: string | null;
          deactivation_reason: string | null;
          rejected_at: string | null;
          rejected_by: string | null;
          reject_reason: string | null;
          onboarding_method: OnboardingMethod;
          account_setup_status: AccountSetupStatus;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          user_id: string;
          email_normalized?: string | null;
          display_name?: string | null;
          role: OrganizationRole;
          status: MemberStatus;
          voice_group_id?: string | null;
          show_in_voice_group?: boolean;
          guest_can_view_sheet_music?: boolean;
          guest_access_expires_at?: string | null;
          approved_at?: string | null;
          approved_by?: string | null;
          deactivated_at?: string | null;
          deactivated_by?: string | null;
          deactivation_reason?: string | null;
          rejected_at?: string | null;
          rejected_by?: string | null;
          reject_reason?: string | null;
          onboarding_method: OnboardingMethod;
          account_setup_status: AccountSetupStatus;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          email_normalized?: string | null;
          display_name?: string | null;
          role?: OrganizationRole;
          status?: MemberStatus;
          voice_group_id?: string | null;
          show_in_voice_group?: boolean;
          guest_can_view_sheet_music?: boolean;
          guest_access_expires_at?: string | null;
          approved_at?: string | null;
          approved_by?: string | null;
          deactivated_at?: string | null;
          deactivated_by?: string | null;
          deactivation_reason?: string | null;
          rejected_at?: string | null;
          rejected_by?: string | null;
          reject_reason?: string | null;
          onboarding_method?: OnboardingMethod;
          account_setup_status?: AccountSetupStatus;
          updated_at?: string;
        };
        Relationships: [];
      };
      ensembles: {
        Row: {
          id: string;
          name: string;
          short_name: string | null;
          status: EnsembleStatus;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          short_name?: string | null;
          status?: EnsembleStatus;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          short_name?: string | null;
          status?: EnsembleStatus;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [];
      };
      ensemble_memberships: {
        Row: {
          id: string;
          organization_membership_id: string;
          ensemble_id: string;
          voice_group_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_membership_id: string;
          ensemble_id: string;
          voice_group_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          voice_group_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ensemble_memberships_organization_ensemble_fkey";
            columns: ["ensemble_id"];
            isOneToOne: false;
            referencedRelation: "ensembles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ensemble_memberships_organization_membership_fkey";
            columns: ["organization_membership_id"];
            isOneToOne: false;
            referencedRelation: "organization_memberships";
            referencedColumns: ["id"];
          },
        ];
      };
      ensemble_pieces: {
        Row: {
          id: string;
          ensemble_id: string;
          piece_id: string;
          status: "active" | "archived";
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          ensemble_id: string;
          piece_id: string;
          status?: "active" | "archived";
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          status?: "active" | "archived";
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ensemble_pieces_organization_ensemble_fkey";
            columns: ["ensemble_id"];
            isOneToOne: false;
            referencedRelation: "ensembles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ensemble_pieces_organization_piece_fkey";
            columns: ["piece_id"];
            isOneToOne: false;
            referencedRelation: "pieces";
            referencedColumns: ["id"];
          },
        ];
      };
      ensemble_piece_file_audiences: {
        Row: {
          id: string;
          ensemble_id: string;
          ensemble_piece_id: string;
          piece_id: string;
          piece_file_id: string;
          audience_scope: AudienceScope;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          ensemble_id: string;
          ensemble_piece_id: string;
          piece_id: string;
          piece_file_id: string;
          audience_scope?: AudienceScope;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          audience_scope?: AudienceScope;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ensemble_piece_file_audiences_piece_file_fkey";
            columns: ["piece_id", "piece_file_id"];
            isOneToOne: false;
            referencedRelation: "piece_files";
            referencedColumns: ["piece_id", "id"];
          },
        ];
      };
      ensemble_piece_file_voice_groups: {
        Row: {
          ensemble_id: string;
          audience_id: string;
          voice_group_id: string;
          created_at: string;
        };
        Insert: {
          ensemble_id: string;
          audience_id: string;
          voice_group_id: string;
          created_at?: string;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "ensemble_piece_file_voice_groups_audience_fkey";
            columns: ["ensemble_id", "audience_id"];
            isOneToOne: false;
            referencedRelation: "ensemble_piece_file_audiences";
            referencedColumns: ["ensemble_id", "id"];
          },
          {
            foreignKeyName: "ensemble_piece_file_voice_groups_voice_group_fkey";
            columns: ["ensemble_id", "voice_group_id"];
            isOneToOne: false;
            referencedRelation: "voice_groups";
            referencedColumns: ["ensemble_id", "id"];
          },
        ];
      };
      organization_audit_events: {
        Row: {
          id: string;
          actor_user_id: string | null;
          actor_membership_id: string | null;
          action: string;
          target_type: string;
          target_id: string | null;
          occurred_at: string;
          metadata: Json;
        };
        Insert: {
          id?: string;
          actor_user_id?: string | null;
          actor_membership_id?: string | null;
          action: string;
          target_type: string;
          target_id?: string | null;
          occurred_at?: string;
          metadata?: Json;
        };
        Update: never;
        Relationships: [];
      };
      organization_settings: {
        Row: {
          id: string;
          organization_name: string;
          organization_short_name: string | null;
          logo_path: string | null;
          is_active: boolean;
          locale: string | null;
          timezone: string | null;
          created_at: string | null;
          updated_at: string | null;
        };
        Insert: {
          id?: string;
          organization_name: string;
          organization_short_name?: string | null;
          logo_path?: string | null;
          is_active?: boolean;
          locale?: string | null;
          timezone?: string | null;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Update: {
          organization_name?: string;
          organization_short_name?: string | null;
          logo_path?: string | null;
          is_active?: boolean;
          locale?: string | null;
          timezone?: string | null;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      voice_groups: {
        Row: {
          id: string;
          ensemble_id: string | null;
          name: string;
          short_name: string | null;
          sort_order: number;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          ensemble_id?: string | null;
          name: string;
          short_name?: string | null;
          sort_order?: number;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          ensemble_id?: string | null;
          name?: string;
          short_name?: string | null;
          sort_order?: number;
          is_active?: boolean;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "voice_groups_organization_ensemble_fkey";
            columns: ["ensemble_id"];
            isOneToOne: false;
            referencedRelation: "ensembles";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          id: string;
          membership_id: string;
          email_normalized: string | null;
          display_name: string | null;
          voice_group_id: string | null;
          role: UserRole;
          status: MemberStatus;
          onboarding_method: OnboardingMethod;
          account_setup_status: AccountSetupStatus;
          guest_can_view_sheet_music: boolean;
          guest_access_expires_at: string | null;
          approved_at: string | null;
          approved_by: string | null;
          deactivated_at: string | null;
          deactivated_by: string | null;
          deactivation_reason: string | null;
          rejected_at: string | null;
          rejected_by: string | null;
          reject_reason: string | null;
          show_in_voice_group: boolean;
          created_at: string | null;
          updated_at: string | null;
        };
        Insert: {
          id: string;
          membership_id?: string;
          email_normalized?: string | null;
          display_name?: string | null;
          voice_group_id?: string | null;
          role?: UserRole;
          status?: MemberStatus;
          onboarding_method?: OnboardingMethod;
          account_setup_status?: AccountSetupStatus;
          guest_can_view_sheet_music?: boolean;
          guest_access_expires_at?: string | null;
          approved_at?: string | null;
          approved_by?: string | null;
          deactivated_at?: string | null;
          deactivated_by?: string | null;
          deactivation_reason?: string | null;
          rejected_at?: string | null;
          rejected_by?: string | null;
          reject_reason?: string | null;
          show_in_voice_group?: boolean;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Update: {
          membership_id?: string;
          email_normalized?: string | null;
          display_name?: string | null;
          voice_group_id?: string | null;
          role?: UserRole;
          status?: MemberStatus;
          onboarding_method?: OnboardingMethod;
          account_setup_status?: AccountSetupStatus;
          guest_can_view_sheet_music?: boolean;
          guest_access_expires_at?: string | null;
          approved_at?: string | null;
          approved_by?: string | null;
          deactivated_at?: string | null;
          deactivated_by?: string | null;
          deactivation_reason?: string | null;
          rejected_at?: string | null;
          rejected_by?: string | null;
          reject_reason?: string | null;
          show_in_voice_group?: boolean;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "profiles_organization_voice_group_fkey";
            columns: ["voice_group_id"];
            isOneToOne: false;
            referencedRelation: "voice_groups";
            referencedColumns: ["id"];
          },
        ];
      };
      choir_invitation_ensemble_assignments: {
        Row: {
          created_at: string;
          ensemble_id: string;
          id: string;
          invitation_id: string;
          voice_group_id: string | null;
        };
        Insert: {
          created_at?: string;
          ensemble_id: string;
          id?: string;
          invitation_id: string;
          voice_group_id?: string | null;
        };
        Update: {
          created_at?: string;
          ensemble_id?: string;
          id?: string;
          invitation_id?: string;
          voice_group_id?: string | null;
        };
        Relationships: [];
      };
      choir_invitations: {
        Row: {
          id: string;
          email_normalized: string;
          display_name: string | null;
          intended_role: UserRole;
          voice_group_id: string | null;
          intended_status: "active";
          guest_can_view_sheet_music: boolean;
          guest_access_expires_at: string | null;
          onboarding_method: "admin_invite" | "admin_created";
          delivery_kind: InvitationDeliveryKind | null;
          delivery_status: InvitationDeliveryStatus;
          delivery_error: string | null;
          requires_password_setup: boolean;
          auth_user_id: string | null;
          // Null once the inviting identity has been deleted: the invitation,
          // its organization, timestamps, and delivery outcome are retained.
          invited_by: string | null;
          invited_at: string;
          last_sent_at: string | null;
          expires_at: string | null;
          accepted_at: string | null;
          cancelled_at: string | null;
          pii_redacted_at: string | null;
          retry_count: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          email_normalized: string;
          display_name?: string | null;
          intended_role: UserRole;
          voice_group_id?: string | null;
          intended_status?: "active";
          guest_can_view_sheet_music?: boolean;
          guest_access_expires_at?: string | null;
          onboarding_method: "admin_invite" | "admin_created";
          delivery_kind?: InvitationDeliveryKind | null;
          delivery_status?: InvitationDeliveryStatus;
          delivery_error?: string | null;
          requires_password_setup?: boolean;
          auth_user_id?: string | null;
          invited_by: string;
          invited_at?: string;
          last_sent_at?: string | null;
          expires_at?: string | null;
          accepted_at?: string | null;
          cancelled_at?: string | null;
          retry_count?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          display_name?: string | null;
          intended_role?: UserRole;
          voice_group_id?: string | null;
          guest_can_view_sheet_music?: boolean;
          guest_access_expires_at?: string | null;
          delivery_kind?: InvitationDeliveryKind | null;
          delivery_status?: InvitationDeliveryStatus;
          delivery_error?: string | null;
          requires_password_setup?: boolean;
          auth_user_id?: string | null;
          last_sent_at?: string | null;
          expires_at?: string | null;
          accepted_at?: string | null;
          cancelled_at?: string | null;
          pii_redacted_at?: string | null;
          retry_count?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "choir_invitations_organization_voice_group_fkey";
            columns: ["voice_group_id"];
            isOneToOne: false;
            referencedRelation: "voice_groups";
            referencedColumns: ["id"];
          },
        ];
      };
      pieces: {
        Row: {
          id: string;
          title: string;
          slug: string;
          composer: string | null;
          arranger: string | null;
          category: string;
          project: string | null;
          status: string | null;
          practice_note: string | null;
          is_visible: boolean | null;
          sort_order: number | null;
          created_at: string | null;
          updated_at: string | null;
        };
        Insert: {
          id?: string;
          title: string;
          slug: string;
          composer?: string | null;
          arranger?: string | null;
          category?: string;
          project?: string | null;
          status?: string | null;
          practice_note?: string | null;
          is_visible?: boolean | null;
          sort_order?: number | null;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Update: {
          id?: string;
          title?: string;
          slug?: string;
          composer?: string | null;
          arranger?: string | null;
          category?: string;
          project?: string | null;
          status?: string | null;
          practice_note?: string | null;
          is_visible?: boolean | null;
          sort_order?: number | null;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      musicxml_playback_analyses: {
        Row: {
          piece_file_id: string;
          source_revision: string;
          schema_version: number;
          compiler_version: string;
          status: "ready" | "ready_with_limitations" | "unavailable";
          playable: boolean;
          reasons: string[];
          warnings: string[];
          detected_parts: Json;
          analysis_error_code: string | null;
          analyzed_at: string;
          updated_at: string;
        };
        Insert: {
          piece_file_id: string;
          source_revision: string;
          schema_version: number;
          compiler_version: string;
          status: "ready" | "ready_with_limitations" | "unavailable";
          playable: boolean;
          reasons?: string[];
          warnings?: string[];
          detected_parts?: Json;
          analysis_error_code?: string | null;
          analyzed_at?: string;
          updated_at?: string;
        };
        Update: {
          source_revision?: string;
          schema_version?: number;
          compiler_version?: string;
          status?: "ready" | "ready_with_limitations" | "unavailable";
          playable?: boolean;
          reasons?: string[];
          warnings?: string[];
          detected_parts?: Json;
          analysis_error_code?: string | null;
          analyzed_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "musicxml_playback_analyses_file_revision_fkey";
            columns: ["piece_file_id", "source_revision"];
            isOneToOne: false;
            referencedRelation: "piece_files";
            referencedColumns: ["id", "storage_path"];
          },
        ];
      };
      musicxml_part_mappings: {
        Row: {
          piece_file_id: string;
          source_part_id: string;
          source_revision: string;
          voice_group_id: string | null;
          role: "voice" | "accompaniment" | "other";
          created_at: string;
          updated_at: string;
        };
        Insert: {
          piece_file_id: string;
          source_part_id: string;
          source_revision: string;
          voice_group_id?: string | null;
          role: "voice" | "accompaniment" | "other";
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          source_revision?: string;
          voice_group_id?: string | null;
          role?: "voice" | "accompaniment" | "other";
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "musicxml_part_mappings_file_revision_fkey";
            columns: ["piece_file_id", "source_revision"];
            isOneToOne: false;
            referencedRelation: "piece_files";
            referencedColumns: ["id", "storage_path"];
          },
          {
            foreignKeyName: "musicxml_part_mappings_voice_group_fkey";
            columns: ["voice_group_id"];
            isOneToOne: false;
            referencedRelation: "voice_groups";
            referencedColumns: ["id"];
          },
        ];
      };
      piece_files: {
        Row: {
          id: string;
          piece_id: string | null;
          file_type: string;
          audience_scope: AudienceScope;
          title: string;
          storage_path: string;
          sort_order: number | null;
          is_sheet_music: boolean;
          is_musicxml_playback: boolean;
          is_musicxml_score_following: boolean;
          musicxml_default_tempo_bpm: number;
          musicxml_min_tempo_bpm: number;
          musicxml_max_tempo_bpm: number;
          created_at: string | null;
        };
        Insert: {
          id?: string;
          piece_id?: string | null;
          file_type: string;
          audience_scope?: AudienceScope;
          title: string;
          storage_path: string;
          sort_order?: number | null;
          is_sheet_music?: boolean;
          is_musicxml_playback?: boolean;
          is_musicxml_score_following?: boolean;
          musicxml_default_tempo_bpm?: number;
          musicxml_min_tempo_bpm?: number;
          musicxml_max_tempo_bpm?: number;
          created_at?: string | null;
        };
        Update: {
          id?: string;
          piece_id?: string | null;
          file_type?: string;
          audience_scope?: AudienceScope;
          title?: string;
          storage_path?: string;
          sort_order?: number | null;
          is_sheet_music?: boolean;
          is_musicxml_playback?: boolean;
          is_musicxml_score_following?: boolean;
          musicxml_default_tempo_bpm?: number;
          musicxml_min_tempo_bpm?: number;
          musicxml_max_tempo_bpm?: number;
          created_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "piece_files_piece_id_fkey";
            columns: ["piece_id"];
            isOneToOne: false;
            referencedRelation: "pieces";
            referencedColumns: ["id"];
          },
        ];
      };
      pdf_annotations: {
        Row: {
          layer_id: string;
          id: string;
          user_id: string | null;
          piece_file_id: string | null;
          learning_resource_id: string | null;
          page_number: number;
          annotation_type: "pen" | "highlight";
          geometry: Json;
          style: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          layer_id?: string;
          id: string;
          user_id: string | null;
          piece_file_id?: string | null;
          learning_resource_id?: string | null;
          page_number: number;
          annotation_type: "pen" | "highlight";
          geometry: Json;
          style: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string | null;
          piece_file_id?: string | null;
          learning_resource_id?: string | null;
          page_number?: number;
          annotation_type?: "pen" | "highlight";
          geometry?: Json;
          style?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: GeneratedDatabase["public"]["Tables"]["pdf_annotations"]["Relationships"];
      };
      playback_sets: {
        Row: {
          id: string;
          piece_id: string;
          ensemble_id: string;
          mode: "traditional" | "mixer_ready";
          name: string;
          synchronization_status:
            | "unverified"
            | "duration_validated"
            | "invalid";
          measure_map_id: string | null;
          idempotency_key: string;
          import_fingerprint: string;
          created_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          piece_id: string;
          ensemble_id: string;
          mode: "traditional" | "mixer_ready";
          name: string;
          synchronization_status?:
            | "unverified"
            | "duration_validated"
            | "invalid";
          measure_map_id?: string | null;
          idempotency_key: string;
          import_fingerprint: string;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["playback_sets"]["Insert"]>;
        Relationships: [];
      };
      playback_tracks: {
        Row: {
          id: string;
          piece_id: string;
          ensemble_id: string;
          playback_set_id: string;
          piece_file_id: string;
          role: "voice" | "accompaniment";
          voice_group_id: string | null;
          duration_seconds: number;
          original_filename: string;
          position: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          piece_id: string;
          ensemble_id: string;
          playback_set_id: string;
          piece_file_id: string;
          role: "voice" | "accompaniment";
          voice_group_id?: string | null;
          duration_seconds: number;
          original_filename: string;
          position?: number;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["playback_tracks"]["Insert"]>;
        Relationships: GeneratedDatabase["public"]["Tables"]["playback_tracks"]["Relationships"];
      };
      rehearsals: {
        Row: {
          ensemble_id: string | null;
          id: string;
          starts_at: string;
          ends_at: string | null;
          type: RehearsalType;
          audience_scope: AudienceScope;
          location: string | null;
          description: string | null;
          planned_notes: string | null;
          archive_summary: string | null;
          worked_on_notes: string | null;
          correction_notes: string | null;
          homework_notes: string | null;
          is_cancelled: boolean;
          archived_at: string | null;
          archive_updated_at: string | null;
          member_hidden_at: string | null;
          created_at: string | null;
          updated_at: string;
        };
        Insert: {
          ensemble_id?: string | null;
          id?: string;
          starts_at: string;
          ends_at?: string | null;
          type?: RehearsalType;
          audience_scope?: AudienceScope;
          location?: string | null;
          description?: string | null;
          planned_notes?: string | null;
          archive_summary?: string | null;
          worked_on_notes?: string | null;
          correction_notes?: string | null;
          homework_notes?: string | null;
          is_cancelled?: boolean;
          archived_at?: string | null;
          archive_updated_at?: string | null;
          member_hidden_at?: string | null;
          created_at?: string | null;
          updated_at?: string;
        };
        Update: {
          ensemble_id?: string | null;
          id?: string;
          starts_at?: string;
          ends_at?: string | null;
          type?: RehearsalType;
          audience_scope?: AudienceScope;
          location?: string | null;
          description?: string | null;
          planned_notes?: string | null;
          archive_summary?: string | null;
          worked_on_notes?: string | null;
          correction_notes?: string | null;
          homework_notes?: string | null;
          is_cancelled?: boolean;
          archived_at?: string | null;
          archive_updated_at?: string | null;
          member_hidden_at?: string | null;
          created_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      rehearsal_voice_groups: {
        Row: {
          ensemble_id: string | null;
          rehearsal_id: string;
          voice_group_id: string;
          created_at: string;
        };
        Insert: {
          ensemble_id?: string | null;
          rehearsal_id: string;
          voice_group_id: string;
          created_at?: string;
        };
        Update: {
          ensemble_id?: string | null;
          rehearsal_id?: string;
          voice_group_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "rehearsal_voice_groups_organization_ensemble_rehearsal_fkey";
            columns: ["ensemble_id", "rehearsal_id"];
            isOneToOne: false;
            referencedRelation: "rehearsals";
            referencedColumns: ["ensemble_id", "id"];
          },
          {
            foreignKeyName: "rehearsal_voice_groups_organization_ensemble_voice_group_fkey";
            columns: ["ensemble_id", "voice_group_id"];
            isOneToOne: false;
            referencedRelation: "voice_groups";
            referencedColumns: ["ensemble_id", "id"];
          },
          {
            foreignKeyName: "rehearsal_voice_groups_rehearsal_fkey";
            columns: ["rehearsal_id"];
            isOneToOne: false;
            referencedRelation: "rehearsals";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rehearsal_voice_groups_voice_group_fkey";
            columns: ["voice_group_id"];
            isOneToOne: false;
            referencedRelation: "voice_groups";
            referencedColumns: ["id"];
          },
        ];
      };
      piece_file_voice_groups: {
        Row: {
          piece_file_id: string;
          voice_group_id: string;
          created_at: string;
        };
        Insert: {
          piece_file_id: string;
          voice_group_id: string;
          created_at?: string;
        };
        Update: {
          piece_file_id?: string;
          voice_group_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "piece_file_voice_groups_file_fkey";
            columns: ["piece_file_id"];
            isOneToOne: false;
            referencedRelation: "piece_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "piece_file_voice_groups_voice_group_fkey";
            columns: ["voice_group_id"];
            isOneToOne: false;
            referencedRelation: "voice_groups";
            referencedColumns: ["id"];
          },
        ];
      };
      calendar_events: {
        Row: {
          id: string;
          title: string;
          event_type: CalendarEventType;
          starts_at: string;
          ends_at: string | null;
          location: string | null;
          description: string | null;
          visibility: CalendarEventVisibility;
          is_cancelled: boolean;
          archived_at: string | null;
          member_hidden_at: string | null;
          created_at: string | null;
          updated_at: string | null;
        };
        Insert: {
          id?: string;
          title: string;
          event_type?: CalendarEventType;
          starts_at: string;
          ends_at?: string | null;
          location?: string | null;
          description?: string | null;
          visibility?: CalendarEventVisibility;
          is_cancelled?: boolean;
          archived_at?: string | null;
          member_hidden_at?: string | null;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Update: {
          id?: string;
          title?: string;
          event_type?: CalendarEventType;
          starts_at?: string;
          ends_at?: string | null;
          location?: string | null;
          description?: string | null;
          visibility?: CalendarEventVisibility;
          is_cancelled?: boolean;
          archived_at?: string | null;
          member_hidden_at?: string | null;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      calendar_subscription_tokens: {
        Row: {
          id: string;
          organization_membership_id: string;
          token_hash: string;
          token_ciphertext: string;
          created_at: string;
          updated_at: string;
          last_rotated_at: string;
          revoked_at: string | null;
        };
        Insert: {
          id?: string;
          organization_membership_id: string;
          token_hash: string;
          token_ciphertext: string;
          created_at?: string;
          updated_at?: string;
          last_rotated_at?: string;
          revoked_at?: string | null;
        };
        Update: {
          token_hash?: string;
          token_ciphertext?: string;
          updated_at?: string;
          last_rotated_at?: string;
          revoked_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "calendar_subscription_tokens_membership_fkey";
            columns: ["organization_membership_id"];
            isOneToOne: true;
            referencedRelation: "organization_memberships";
            referencedColumns: ["id"];
          },
        ];
      };
      calendar_retention_policy: {
        Row: {
          id: boolean;
          archive_before: string | null;
          member_hide_before: string | null;
          admin_delete_before: string | null;
          created_at: string | null;
          updated_at: string | null;
        };
        Insert: {
          id?: boolean;
          archive_before?: string | null;
          member_hide_before?: string | null;
          admin_delete_before?: string | null;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Update: {
          id?: boolean;
          archive_before?: string | null;
          member_hide_before?: string | null;
          admin_delete_before?: string | null;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      projects: {
        Row: {
          id: string;
          title: string;
          slug: string;
          description: string | null;
          starts_at: string | null;
          location: string | null;
          is_published: boolean;
          created_at: string | null;
          updated_at: string | null;
        };
        Insert: {
          id?: string;
          title: string;
          slug: string;
          description?: string | null;
          starts_at?: string | null;
          location?: string | null;
          is_published?: boolean;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Update: {
          id?: string;
          title?: string;
          slug?: string;
          description?: string | null;
          starts_at?: string | null;
          location?: string | null;
          is_published?: boolean;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Relationships: [];
      };
      project_ensembles: {
        Row: {
          id: string;
          project_id: string;
          ensemble_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          project_id: string;
          ensemble_id: string;
          created_at?: string;
        };
        Update: never;
        Relationships: [
          {
            foreignKeyName: "project_ensembles_organization_ensemble_fkey";
            columns: ["ensemble_id"];
            isOneToOne: false;
            referencedRelation: "ensembles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "project_ensembles_organization_project_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      project_pieces: {
        Row: {
          project_id: string;
          piece_id: string;
          sort_order: number | null;
        };
        Insert: {
          project_id: string;
          piece_id: string;
          sort_order?: number | null;
        };
        Update: {
          project_id?: string;
          piece_id?: string;
          sort_order?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "project_pieces_piece_id_fkey";
            columns: ["piece_id"];
            isOneToOne: false;
            referencedRelation: "pieces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "project_pieces_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      recordings: {
        Row: {
          id: string;
          project_id: string | null;
          piece_id: string | null;
          title: string;
          description: string | null;
          recording_date: string | null;
          recording_type: string;
          storage_path: string | null;
          external_url: string | null;
          sort_order: number | null;
          is_published: boolean;
          created_at: string | null;
          updated_at: string | null;
        };
        Insert: {
          id?: string;
          project_id?: string | null;
          piece_id?: string | null;
          title: string;
          description?: string | null;
          recording_date?: string | null;
          recording_type?: string;
          storage_path?: string | null;
          external_url?: string | null;
          sort_order?: number | null;
          is_published?: boolean;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Update: {
          id?: string;
          project_id?: string | null;
          piece_id?: string | null;
          title?: string;
          description?: string | null;
          recording_date?: string | null;
          recording_type?: string;
          storage_path?: string | null;
          external_url?: string | null;
          sort_order?: number | null;
          is_published?: boolean;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "recordings_piece_id_fkey";
            columns: ["piece_id"];
            isOneToOne: false;
            referencedRelation: "pieces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recordings_project_id_fkey";
            columns: ["project_id"];
            isOneToOne: false;
            referencedRelation: "projects";
            referencedColumns: ["id"];
          },
        ];
      };
      piece_reference_recordings: {
        Row: {
          id: string;
          piece_id: string | null;
          title: string;
          description: string | null;
          recording_type: string;
          storage_path: string | null;
          external_url: string | null;
          youtube_video_id: string | null;
          sort_order: number | null;
          is_published: boolean;
          created_at: string | null;
          updated_at: string | null;
        };
        Insert: {
          id?: string;
          piece_id?: string | null;
          title: string;
          description?: string | null;
          recording_type?: string;
          storage_path?: string | null;
          external_url?: string | null;
          youtube_video_id?: string | null;
          sort_order?: number | null;
          is_published?: boolean;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Update: {
          id?: string;
          piece_id?: string | null;
          title?: string;
          description?: string | null;
          recording_type?: string;
          storage_path?: string | null;
          external_url?: string | null;
          youtube_video_id?: string | null;
          sort_order?: number | null;
          is_published?: boolean;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "piece_reference_recordings_piece_id_fkey";
            columns: ["piece_id"];
            isOneToOne: false;
            referencedRelation: "pieces";
            referencedColumns: ["id"];
          },
        ];
      };
      rehearsal_pieces: {
        Row: {
          id: string;
          rehearsal_id: string | null;
          piece_id: string | null;
          note: string | null;
          worked_on_note: string | null;
          planned: boolean | null;
          actually_rehearsed: boolean | null;
          sort_order: number | null;
        };
        Insert: {
          id?: string;
          rehearsal_id?: string | null;
          piece_id?: string | null;
          note?: string | null;
          worked_on_note?: string | null;
          planned?: boolean | null;
          actually_rehearsed?: boolean | null;
          sort_order?: number | null;
        };
        Update: {
          id?: string;
          rehearsal_id?: string | null;
          piece_id?: string | null;
          note?: string | null;
          worked_on_note?: string | null;
          planned?: boolean | null;
          actually_rehearsed?: boolean | null;
          sort_order?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "rehearsal_pieces_piece_id_fkey";
            columns: ["piece_id"];
            isOneToOne: false;
            referencedRelation: "pieces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rehearsal_pieces_rehearsal_id_fkey";
            columns: ["rehearsal_id"];
            isOneToOne: false;
            referencedRelation: "rehearsals";
            referencedColumns: ["id"];
          },
        ];
      };
      rehearsal_practice_sections: {
        Row: {
          ensemble_id: string;
          id: string;
          rehearsal_id: string | null;
          practice_section_id: string | null;
          sort_order: number | null;
          target_voice_group_id: string | null;
          created_at: string | null;
        };
        Insert: {
          ensemble_id: string;
          id?: string;
          rehearsal_id?: string | null;
          practice_section_id?: string | null;
          sort_order?: number | null;
          target_voice_group_id?: string | null;
          created_at?: string | null;
        };
        Update: {
          ensemble_id?: string;
          id?: string;
          rehearsal_id?: string | null;
          practice_section_id?: string | null;
          sort_order?: number | null;
          target_voice_group_id?: string | null;
          created_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "rehearsal_practice_sections_exact_rehearsal_fkey";
            columns: ["ensemble_id", "rehearsal_id"];
            isOneToOne: false;
            referencedRelation: "rehearsals";
            referencedColumns: ["ensemble_id", "id"];
          },
          {
            foreignKeyName: "rehearsal_practice_sections_organization_section_fkey";
            columns: ["practice_section_id"];
            isOneToOne: false;
            referencedRelation: "practice_sections";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rehearsal_practice_sections_target_voice_group_fkey";
            columns: ["ensemble_id", "target_voice_group_id"];
            isOneToOne: false;
            referencedRelation: "voice_groups";
            referencedColumns: ["ensemble_id", "id"];
          },
          {
            foreignKeyName: "rehearsal_practice_sections_practice_section_id_fkey";
            columns: ["practice_section_id"];
            isOneToOne: false;
            referencedRelation: "practice_sections";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rehearsal_practice_sections_rehearsal_id_fkey";
            columns: ["rehearsal_id"];
            isOneToOne: false;
            referencedRelation: "rehearsals";
            referencedColumns: ["id"];
          },
        ];
      };
      rehearsal_attendance: {
        // membership_id is derived by a database trigger from
        // user_id and is never supplied by a caller.
        // voice_group_label_snapshot and anonymized_at are written only by the
        // control-plane anonymization that runs during member removal. They are
        // present here so reads can distinguish a live participant from
        // anonymous rehearsal history, not so writers can set them.
        Row: {
          id: string;
          rehearsal_id: string | null;
          user_id: string | null;
          membership_id: string | null;
          attended: boolean;
          note: string | null;
          voice_group_label_snapshot: string | null;
          anonymized_at: string | null;
          created_at: string | null;
          updated_at: string | null;
        };
        Insert: {
          id?: string;
          rehearsal_id?: string | null;
          user_id?: string | null;
          membership_id?: string | null;
          attended?: boolean;
          note?: string | null;
          voice_group_label_snapshot?: string | null;
          anonymized_at?: string | null;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Update: {
          id?: string;
          rehearsal_id?: string | null;
          user_id?: string | null;
          membership_id?: string | null;
          attended?: boolean;
          note?: string | null;
          voice_group_label_snapshot?: string | null;
          anonymized_at?: string | null;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "rehearsal_attendance_organization_membership_fkey";
            columns: ["membership_id"];
            isOneToOne: false;
            referencedRelation: "organization_memberships";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rehearsal_attendance_organization_rehearsal_fkey";
            columns: ["rehearsal_id"];
            isOneToOne: false;
            referencedRelation: "rehearsals";
            referencedColumns: ["id"];
          },
        ];
      };
      practice_assignments: {
        Row: {
          ensemble_id: string | null;
          id: string;
          piece_id: string | null;
          practice_section_id: string | null;
          rehearsal_id: string | null;
          source_rehearsal_id: string | null;
          title: string;
          description: string | null;
          audience_scope: AudienceScope;
          due_at: string | null;
          sort_order: number | null;
          is_active: boolean | null;
          created_at: string | null;
          updated_at: string | null;
        };
        Insert: {
          ensemble_id?: string | null;
          id?: string;
          piece_id?: string | null;
          practice_section_id?: string | null;
          rehearsal_id?: string | null;
          source_rehearsal_id?: string | null;
          title: string;
          description?: string | null;
          audience_scope?: AudienceScope;
          due_at?: string | null;
          sort_order?: number | null;
          is_active?: boolean | null;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Update: {
          ensemble_id?: string | null;
          id?: string;
          piece_id?: string | null;
          practice_section_id?: string | null;
          rehearsal_id?: string | null;
          source_rehearsal_id?: string | null;
          title?: string;
          description?: string | null;
          audience_scope?: AudienceScope;
          due_at?: string | null;
          sort_order?: number | null;
          is_active?: boolean | null;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "practice_assignments_organization_ensemble_fkey";
            columns: ["ensemble_id"];
            isOneToOne: false;
            referencedRelation: "ensembles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "practice_assignments_organization_ensemble_piece_fkey";
            columns: ["ensemble_id", "piece_id"];
            isOneToOne: false;
            referencedRelation: "ensemble_pieces";
            referencedColumns: ["ensemble_id", "piece_id"];
          },
          {
            foreignKeyName: "practice_assignments_organization_ensemble_rehearsal_fkey";
            columns: ["ensemble_id", "rehearsal_id"];
            isOneToOne: false;
            referencedRelation: "rehearsals";
            referencedColumns: ["ensemble_id", "id"];
          },
          {
            foreignKeyName: "practice_assignments_organization_ensemble_source_rehearsal_fke";
            columns: ["ensemble_id", "source_rehearsal_id"];
            isOneToOne: false;
            referencedRelation: "rehearsals";
            referencedColumns: ["ensemble_id", "id"];
          },
          {
            foreignKeyName: "practice_assignments_organization_piece_fkey";
            columns: ["piece_id"];
            isOneToOne: false;
            referencedRelation: "pieces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "practice_assignments_organization_piece_section_fkey";
            columns: ["piece_id", "practice_section_id"];
            isOneToOne: false;
            referencedRelation: "practice_sections";
            referencedColumns: ["piece_id", "id"];
          },
          {
            foreignKeyName: "practice_assignments_rehearsal_id_fkey";
            columns: ["rehearsal_id"];
            isOneToOne: false;
            referencedRelation: "rehearsals";
            referencedColumns: ["id"];
          },
        ];
      };
      practice_sections: {
        Row: {
          id: string;
          piece_id: string | null;
          title: string;
          description: string | null;
          audience_scope: AudienceScope;
          start_measure: number | null;
          end_measure: number | null;
          is_standalone?: boolean;
          created_for_assignment_id?: string | null;
          playback_set_id?: string | null;
          audio_file_id: string | null;
          musicxml_file_id: string | null;
          musicxml_renderer: string;
          musicxml_default_tempo_bpm: number;
          audio_start_seconds: number | null;
          audio_end_seconds: number | null;
          default_tempo_percent: number | null;
          sort_order: number | null;
          source_ensemble_id: string | null;
          source_rehearsal_id: string | null;
          is_active: boolean | null;
          created_at: string | null;
          updated_at: string | null;
        };
        Insert: {
          id?: string;
          piece_id?: string | null;
          title: string;
          description?: string | null;
          audience_scope?: AudienceScope;
          start_measure?: number | null;
          end_measure?: number | null;
          is_standalone?: boolean;
          created_for_assignment_id?: string | null;
          playback_set_id?: string | null;
          audio_file_id?: string | null;
          musicxml_file_id?: string | null;
          musicxml_renderer?: string;
          musicxml_default_tempo_bpm?: number;
          audio_start_seconds?: number | null;
          audio_end_seconds?: number | null;
          default_tempo_percent?: number | null;
          sort_order?: number | null;
          source_ensemble_id?: string | null;
          source_rehearsal_id?: string | null;
          is_active?: boolean | null;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Update: {
          id?: string;
          piece_id?: string | null;
          title?: string;
          description?: string | null;
          audience_scope?: AudienceScope;
          start_measure?: number | null;
          end_measure?: number | null;
          is_standalone?: boolean;
          created_for_assignment_id?: string | null;
          playback_set_id?: string | null;
          audio_file_id?: string | null;
          musicxml_file_id?: string | null;
          musicxml_renderer?: string;
          musicxml_default_tempo_bpm?: number;
          audio_start_seconds?: number | null;
          audio_end_seconds?: number | null;
          default_tempo_percent?: number | null;
          sort_order?: number | null;
          source_ensemble_id?: string | null;
          source_rehearsal_id?: string | null;
          is_active?: boolean | null;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "practice_sections_organization_source_rehearsal_fkey";
            columns: ["source_ensemble_id", "source_rehearsal_id"];
            isOneToOne: false;
            referencedRelation: "rehearsals";
            referencedColumns: ["ensemble_id", "id"];
          },
          {
            foreignKeyName: "practice_sections_audio_file_id_fkey";
            columns: ["audio_file_id"];
            isOneToOne: false;
            referencedRelation: "piece_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "practice_sections_musicxml_file_id_fkey";
            columns: ["musicxml_file_id"];
            isOneToOne: false;
            referencedRelation: "piece_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "practice_sections_piece_id_fkey";
            columns: ["piece_id"];
            isOneToOne: false;
            referencedRelation: "pieces";
            referencedColumns: ["id"];
          },
        ];
      };
      measure_time_maps: {
        Row: {
          id: string;
          piece_id: string;
          audio_file_id: string;
          source: string;
          playback_order_string: string | null;
          entry_count: number;
          has_review_items: boolean;
          is_active: boolean;
          loop_end_trim_ms: number;
          reference_bpm: number | null;
          imported_by: string | null;
          imported_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          piece_id: string;
          audio_file_id: string;
          source?: string;
          playback_order_string?: string | null;
          entry_count?: number;
          has_review_items?: boolean;
          is_active?: boolean;
          loop_end_trim_ms?: number;
          reference_bpm?: number | null;
          imported_by?: string | null;
          imported_at?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          piece_id?: string;
          audio_file_id?: string;
          source?: string;
          playback_order_string?: string | null;
          entry_count?: number;
          has_review_items?: boolean;
          is_active?: boolean;
          loop_end_trim_ms?: number;
          reference_bpm?: number | null;
          imported_by?: string | null;
          imported_at?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "measure_time_maps_audio_file_id_fkey";
            columns: ["audio_file_id"];
            isOneToOne: false;
            referencedRelation: "piece_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "measure_time_maps_piece_id_fkey";
            columns: ["piece_id"];
            isOneToOne: false;
            referencedRelation: "pieces";
            referencedColumns: ["id"];
          },
        ];
      };
      measure_time_map_entries: {
        Row: {
          id: string;
          map_id: string;
          play_index: number;
          internal_measure: number;
          external_measure: string | null;
          occurrence: number;
          start_seconds: number | null;
          end_seconds: number | null;
          duration_seconds: number | null;
          needs_review: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          map_id: string;
          play_index: number;
          internal_measure: number;
          external_measure?: string | null;
          occurrence?: number;
          start_seconds?: number | null;
          end_seconds?: number | null;
          duration_seconds?: number | null;
          needs_review?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          map_id?: string;
          play_index?: number;
          internal_measure?: number;
          external_measure?: string | null;
          occurrence?: number;
          start_seconds?: number | null;
          end_seconds?: number | null;
          duration_seconds?: number | null;
          needs_review?: boolean;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "measure_time_map_entries_organization_map_fkey";
            columns: ["map_id"];
            isOneToOne: false;
            referencedRelation: "measure_time_maps";
            referencedColumns: ["id"];
          },
        ];
      };
      user_activity_summary: {
        Row: {
          user_id: string;
          last_meaningful_at: string | null;
          last_activity_type: string | null;
          last_activity_label: string | null;
          last_practice_at: string | null;
          last_learning_resource_at: string | null;
          last_planning_at: string | null;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          last_meaningful_at?: string | null;
          last_activity_type?: string | null;
          last_activity_label?: string | null;
          last_practice_at?: string | null;
          last_learning_resource_at?: string | null;
          last_planning_at?: string | null;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          last_meaningful_at?: string | null;
          last_activity_type?: string | null;
          last_activity_label?: string | null;
          last_practice_at?: string | null;
          last_learning_resource_at?: string | null;
          last_planning_at?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      practice_assignment_voice_groups: {
        Row: {
          ensemble_id: string | null;
          practice_assignment_id: string;
          voice_group_id: string;
          created_at: string;
        };
        Insert: {
          ensemble_id?: string | null;
          practice_assignment_id: string;
          voice_group_id: string;
          created_at?: string;
        };
        Update: {
          ensemble_id?: string | null;
          practice_assignment_id?: string;
          voice_group_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "practice_assignment_voice_groups_assignment_fkey";
            columns: ["practice_assignment_id"];
            isOneToOne: false;
            referencedRelation: "practice_assignments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "practice_assignment_voice_groups_ensemble_assignment_fkey";
            columns: ["ensemble_id", "practice_assignment_id"];
            isOneToOne: false;
            referencedRelation: "practice_assignments";
            referencedColumns: ["ensemble_id", "id"];
          },
          {
            foreignKeyName: "practice_assignment_voice_groups_ensemble_voice_group_fkey";
            columns: ["ensemble_id", "voice_group_id"];
            isOneToOne: false;
            referencedRelation: "voice_groups";
            referencedColumns: ["ensemble_id", "id"];
          },
          {
            foreignKeyName: "practice_assignment_voice_groups_voice_group_fkey";
            columns: ["voice_group_id"];
            isOneToOne: false;
            referencedRelation: "voice_groups";
            referencedColumns: ["id"];
          },
        ];
      };
      practice_section_voice_groups: {
        Row: {
          practice_section_id: string;
          voice_group_id: string;
          created_at: string;
        };
        Insert: {
          practice_section_id: string;
          voice_group_id: string;
          created_at?: string;
        };
        Update: {
          practice_section_id?: string;
          voice_group_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "practice_section_voice_groups_section_fkey";
            columns: ["practice_section_id"];
            isOneToOne: false;
            referencedRelation: "practice_sections";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "practice_section_voice_groups_voice_group_fkey";
            columns: ["voice_group_id"];
            isOneToOne: false;
            referencedRelation: "voice_groups";
            referencedColumns: ["id"];
          },
        ];
      };
      user_resource_activity: {
        Row: {
          id: string;
          user_id: string;
          resource_type: string;
          resource_id: string;
          first_seen_at: string;
          last_seen_at: string;
          activity_type: string;
          seen_count: number;
          completed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          resource_type: string;
          resource_id: string;
          first_seen_at?: string;
          last_seen_at?: string;
          activity_type: string;
          seen_count?: number;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          resource_type?: string;
          resource_id?: string;
          first_seen_at?: string;
          last_seen_at?: string;
          activity_type?: string;
          seen_count?: number;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_piece_activity: {
        Row: {
          user_id: string;
          piece_id: string;
          first_opened_at: string | null;
          last_opened_at: string | null;
          opened_count: number | null;
          created_at: string | null;
          updated_at: string | null;
        };
        Insert: {
          user_id: string;
          piece_id: string;
          first_opened_at?: string | null;
          last_opened_at?: string | null;
          opened_count?: number | null;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Update: {
          user_id?: string;
          piece_id?: string;
          first_opened_at?: string | null;
          last_opened_at?: string | null;
          opened_count?: number | null;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "user_piece_activity_piece_id_fkey";
            columns: ["piece_id"];
            isOneToOne: false;
            referencedRelation: "pieces";
            referencedColumns: ["id"];
          },
        ];
      };
      learning_resources: {
        Row: {
          id: string;
          title: string;
          slug: string;
          category: string;
          description: string | null;
          resource_type: string | null;
          file_path: string | null;
          musicxml_file_path: string | null;
          audio_file_path: string | null;
          musicxml_renderer: string;
          default_tempo_bpm: number;
          default_warmup_direction: string;
          allow_transposition: boolean;
          min_transpose_semitones: number;
          max_transpose_semitones: number;
          default_transpose_semitones: number;
          allow_looping: boolean;
          external_url: string | null;
          youtube_video_id: string | null;
          difficulty: string | null;
          estimated_minutes: number | null;
          sort_order: number | null;
          is_first_step: boolean;
          is_visible: boolean | null;
          created_at: string | null;
          updated_at: string | null;
        };
        Insert: {
          id?: string;
          title: string;
          slug: string;
          category: string;
          description?: string | null;
          resource_type?: string | null;
          file_path?: string | null;
          musicxml_file_path?: string | null;
          audio_file_path?: string | null;
          musicxml_renderer?: string;
          default_tempo_bpm?: number;
          default_warmup_direction?: string;
          allow_transposition?: boolean;
          min_transpose_semitones?: number;
          max_transpose_semitones?: number;
          default_transpose_semitones?: number;
          allow_looping?: boolean;
          external_url?: string | null;
          youtube_video_id?: string | null;
          difficulty?: string | null;
          estimated_minutes?: number | null;
          sort_order?: number | null;
          is_first_step?: boolean;
          is_visible?: boolean | null;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Update: {
          id?: string;
          title?: string;
          slug?: string;
          category?: string;
          description?: string | null;
          resource_type?: string | null;
          file_path?: string | null;
          musicxml_file_path?: string | null;
          audio_file_path?: string | null;
          musicxml_renderer?: string;
          default_tempo_bpm?: number;
          default_warmup_direction?: string;
          allow_transposition?: boolean;
          min_transpose_semitones?: number;
          max_transpose_semitones?: number;
          default_transpose_semitones?: number;
          allow_looping?: boolean;
          external_url?: string | null;
          youtube_video_id?: string | null;
          difficulty?: string | null;
          estimated_minutes?: number | null;
          sort_order?: number | null;
          is_first_step?: boolean;
          is_visible?: boolean | null;
          created_at?: string | null;
          updated_at?: string | null;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      save_practice_task: { Args: { target_ensemble_id: string; target_task: Json }; Returns: string };
      start_bulk_member_operation: {
        Args: { target_id: string; target_actor_membership_id: string; target_rows: Json; target_results: Json };
        Returns: undefined;
      };
      add_member_initial_ensemble: {
        Args: { target_membership_id: string; target_ensemble_id: string; target_voice_group_id?: string | null };
        Returns: undefined;
      };
      get_calendar_subscription_token: {
        Args: {
          target_membership_id: string;
        };
        Returns: {
          token_ciphertext: string;
          created_at: string;
          last_rotated_at: string;
        }[];
      };
      read_calendar_subscription_feed: {
        Args: { target_token_hash: string };
        Returns: {
          organization_name: string;
          organization_locale: string | null;
          organization_timezone: string | null;
          event_kind: string | null;
          event_id: string | null;
          ensemble_name: string | null;
          rehearsal_type: string | null;
          title: string | null;
          starts_at: string | null;
          ends_at: string | null;
          location: string | null;
          description: string | null;
          is_cancelled: boolean | null;
          updated_at: string | null;
        }[];
      };
      revoke_calendar_subscription_token: {
        Args: {
          target_membership_id: string;
        };
        Returns: boolean;
      };
      save_calendar_subscription_token: {
        Args: {
          new_token_ciphertext: string;
          new_token_hash: string;
          target_membership_id: string;
          target_user_id: string;
        };
        Returns: {
          created_at: string;
          last_rotated_at: string;
        }[];
      };
      create_ensemble_aware_organization_invitation: {
        Args: {
          target_invitation_id: string;
          target_email_normalized: string;
          target_display_name: string;
          target_role: UserRole;
          target_ensemble_assignments: Json;
          target_guest_can_view_sheet_music: boolean;
          target_guest_access_expires_at: string | null;
          target_onboarding_method: "admin_invite" | "admin_created";
          target_expires_at: string;
        };
        Returns: Database["public"]["Tables"]["choir_invitations"]["Row"][];
      };
      ensure_ensemble_onboarding_membership: {
        Args: {
          target_invitation_id: string;
          target_auth_user_id: string;
          target_email_normalized: string;
          target_display_name: string | null;
          target_onboarding_method: "admin_invite" | "admin_created";
          target_allow_existing?: boolean;
        };
        Returns: {
          membership_id: string;
          membership_status: MemberStatus;
          membership_account_setup_status: AccountSetupStatus;
          already_existed: boolean;
        }[];
      };
      apply_ensemble_onboarding_membership_state: {
        Args: {
          target_invitation_id: string;
          target_auth_user_id: string;
          target_transition: "invited" | "activated" | "delivery_failed";
          target_display_name?: string | null;
          target_account_setup_status?: "ready" | "setup_required" | null;
        };
        Returns: {
          membership_id: string;
          membership_status: MemberStatus;
          membership_account_setup_status: AccountSetupStatus;
        }[];
      };
      approve_member_with_ensemble_assignments: {
        Args: {
          target_membership_id: string;
          target_role: UserRole;
          target_ensemble_assignments: Json;
          target_guest_can_view_sheet_music?: boolean | null;
          target_guest_access_expires_at?: string | null;
          target_display_name?: string | null;
        };
        Returns: undefined;
      };
      update_member_ensemble_participation: {
        Args: {
          target_membership_id: string;
          target_role: UserRole;
          target_ensemble_assignments: Json;
          target_guest_can_view_sheet_music?: boolean | null;
          target_guest_access_expires_at?: string | null;
        };
        Returns: undefined;
      };
      reactivate_member_with_ensemble_assignments: {
        Args: {
          target_membership_id: string;
          target_ensemble_assignments?: Json | null;
        };
        Returns: undefined;
      };
      create_ensemble: {
        Args: {
          target_ensemble_id: string;
          target_name: string;
          target_short_name?: string | null;
        };
        Returns: {
          ensemble_id: string;
          ensemble_name: string;
          ensemble_short_name: string | null;
          ensemble_status: EnsembleStatus;
          ensemble_sort_order: number;
        }[];
      };
      update_ensemble_metadata: {
        Args: {
          target_ensemble_id: string;
          target_name: string;
          target_short_name?: string | null;
        };
        Returns: {
          ensemble_id: string;
          ensemble_name: string;
          ensemble_short_name: string | null;
          ensemble_status: EnsembleStatus;
          ensemble_sort_order: number;
        }[];
      };
      archive_ensemble: {
        Args: {
          target_ensemble_id: string;
        };
        Returns: { ensemble_id: string; ensemble_status: EnsembleStatus }[];
      };
      reactivate_ensemble: {
        Args: {
          target_ensemble_id: string;
        };
        Returns: { ensemble_id: string; ensemble_status: EnsembleStatus }[];
      };
      reorder_ensembles: {
        Args: {
          target_status: EnsembleStatus;
          target_ensemble_ids: string[];
        };
        Returns: { ensemble_id: string; ensemble_sort_order: number }[];
      };
      update_organization_admin_governance: {
        Args: {
          target_admins_can_manage_admins: boolean;
        };
        Returns: boolean;
      };
      update_organization_metadata: {
        Args: {
          target_organization_name: string;
          target_organization_short_name?: string | null;
        };
        Returns: {
          organization_name: string;
          organization_short_name: string | null;
        }[];
      };
      authorize_private_storage_read: {
        Args: {
          target_bucket_id: string;
          target_object_name: string;
          target_resource_kind: StorageResourceKind;
          target_resource_id: string;
        };
        Returns: boolean;
      };
      reserve_concert_recording_storage_upload: {
        Args: {
          target_project_id: string;
          target_recording_id: string;
          target_object_name: string;
          target_reserved_size_bytes: number;
        };
        Returns: string;
      };
      reserve_learning_resource_storage_upload: {
        Args: {
          target_learning_resource_id: string;
          target_resource_kind:
            | "learning_resource_pdf"
            | "learning_resource_musicxml"
            | "learning_resource_audio";
          target_object_name: string;
          target_reserved_size_bytes: number;
        };
        Returns: string;
      };
      reserve_storage_object_upload: {
        Args: {
          target_bucket_id: string;
          target_object_name: string;
          target_resource_kind: StorageResourceKind;
          target_reserved_size_bytes: number;
        };
        Returns: string;
      };
      finalize_storage_object_upload: {
        Args: {
          target_bucket_id: string;
          target_object_name: string;
          target_resource_kind: StorageResourceKind;
          target_resource_id: string;
          target_reservation_token: string;
        };
        Returns: boolean;
      };
      release_storage_object_upload: {
        Args: {
          target_bucket_id: string;
          target_object_name: string;
          target_reservation_token: string;
        };
        Returns: boolean;
      };
      begin_storage_object_upload_cleanup: {
        Args: {
          target_bucket_id: string;
          target_object_name: string;
          target_reservation_token: string;
        };
        Returns: boolean;
      };
      begin_storage_object_cleanup: {
        Args: {
          target_bucket_id: string;
          target_object_name: string;
        };
        Returns: Json;
      };
      expire_storage_object_upload: {
        Args: {
          target_bucket_id: string;
          target_object_name: string;
        };
        Returns: boolean;
      };
      retire_storage_object_binding: {
        Args: {
          target_bucket_id: string;
          target_object_name: string;
          target_cleanup_token: string;
          target_cleanup_generation: number;
        };
        Returns: boolean;
      };
      complete_account_setup_state: {
        Args: {
          target_membership_id: string;
          target_display_name: string;
        };
        Returns: boolean;
      };
      current_user_has_password: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      complete_recovered_account_setup_state: {
        Args: Record<string, never>;
        Returns: number;
      };
      save_calendar_retention_policy: {
        Args: {
          target_archive_before: string;
          target_member_hide_before: string;
          target_admin_delete_before: string | null;
        };
        Returns: {
          archive_before: string;
          member_hide_before: string;
          admin_delete_before: string | null;
        }[];
      };
      run_calendar_retention_cleanup: {
        Args: Record<string, never>;
        Returns: {
          archived_rehearsals: number;
          archived_calendar_events: number;
          hidden_rehearsals: number;
          hidden_calendar_events: number;
        }[];
      };
      delete_calendar_retention_items: {
        Args: Record<string, never>;
        Returns: {
          deleted_rehearsals: number;
          deleted_calendar_events: number;
        }[];
      };
      transfer_organization_ownership: {
        Args: {
          target_membership_id: string;
        };
        Returns: undefined;
      };
      update_profile_presentation: {
        Args: {
          target_display_name: string;
          target_membership_id: string;
          target_show_in_voice_group: boolean;
        };
        Returns: {
          display_name: string | null;
          show_in_voice_group: boolean;
          voice_group_id: string | null;
        }[];
      };
      accept_member_invitation: {
        Args: { target_invitation_id: string };
        Returns: {
          invitation_id: string;
          onboarding_method: OnboardingMethod;
          requires_password_setup: boolean;
        }[];
      };
      update_profile_display_name: {
        Args: {
          target_display_name: string;
          target_membership_id: string;
        };
        Returns: { display_name: string }[];
      };
      approve_member: {
        Args: {
          target_membership_id: string;
          target_role: UserRole;
          target_voice_group_id?: string | null;
          target_guest_can_view_sheet_music?: boolean | null;
          target_guest_access_expires_at?: string | null;
          target_display_name?: string | null;
        };
        Returns: undefined;
      };
      create_organization_invitation: {
        Args: {
          target_invitation_id: string;
          target_email_normalized: string;
          target_display_name: string;
          target_role: UserRole;
          target_voice_group_id: string | null;
          target_guest_can_view_sheet_music: boolean;
          target_guest_access_expires_at: string | null;
          target_onboarding_method: "admin_invite" | "admin_created";
          target_expires_at: string;
        };
        Returns: {
          id: string;
          email_normalized: string;
          display_name: string | null;
          intended_role: UserRole;
          voice_group_id: string | null;
          intended_status: "active";
          guest_can_view_sheet_music: boolean;
          guest_access_expires_at: string | null;
          onboarding_method: "admin_invite" | "admin_created";
          delivery_kind: InvitationDeliveryKind | null;
          delivery_status: InvitationDeliveryStatus;
          delivery_error: string | null;
          requires_password_setup: boolean;
          auth_user_id: string | null;
          invited_by: string | null;
          invited_at: string;
          last_sent_at: string | null;
          expires_at: string | null;
          accepted_at: string | null;
          cancelled_at: string | null;
          pii_redacted_at: string | null;
          retry_count: number;
          created_at: string;
          updated_at: string;
        }[];
      };
      cancel_member_invitation: {
        Args: {
          target_invitation_id: string;
          target_failed_record?: boolean;
        };
        Returns: undefined;
      };
      remove_organization_member: {
        Args: {
          target_membership_id: string;
        };
        Returns: undefined;
      };
      ensure_onboarding_membership: {
        Args: {
          target_auth_user_id: string;
          target_email_normalized: string;
          target_display_name: string | null;
          target_role: UserRole;
          target_voice_group_id: string | null;
          target_onboarding_method: "admin_invite" | "admin_created";
          target_guest_can_view_sheet_music: boolean;
          target_guest_access_expires_at: string | null;
          target_allow_existing: boolean;
        };
        Returns: {
          membership_id: string;
          membership_status: MemberStatus;
          membership_account_setup_status: AccountSetupStatus;
          already_existed: boolean;
        }[];
      };
      apply_onboarding_membership_state: {
        Args: {
          target_auth_user_id: string;
          target_transition: "invited" | "activated" | "delivery_failed";
          target_display_name?: string | null;
          target_role?: UserRole | null;
          target_voice_group_id?: string | null;
          target_guest_can_view_sheet_music?: boolean | null;
          target_guest_access_expires_at?: string | null;
          target_account_setup_status?: "ready" | "setup_required" | null;
        };
        Returns: {
          membership_id: string;
          membership_status: MemberStatus;
          membership_account_setup_status: AccountSetupStatus;
        }[];
      };
      update_member_status: {
        Args: {
          target_membership_id: string;
          target_transition:
            | "reject"
            | "withdraw"
            | "deactivate"
            | "reactivate"
            | "block"
            | "unblock";
          target_reason?: string | null;
        };
        Returns: undefined;
      };
      set_member_role: {
        Args: {
          target_membership_id: string;
          target_role: UserRole;
          target_guest_can_view_sheet_music?: boolean | null;
          target_guest_access_expires_at?: string | null;
        };
        Returns: undefined;
      };
      update_member_voice_group: {
        Args: {
          target_membership_id: string;
          target_voice_group_id?: string | null;
        };
        Returns: undefined;
      };
      get_visible_voice_group_members: {
        Args: {
          target_voice_group_id: string;
        };
        Returns: {
          id: string;
          display_name: string;
          voice_group_id: string;
          voice_group_name: string;
        }[];
      };
      get_visible_ensemble_voice_group_members: {
        Args: {
          target_ensemble_id: string;
          target_voice_group_id: string;
        };
        Returns: {
          id: string;
          display_name: string;
          voice_group_id: string;
          voice_group_name: string;
        }[];
      };
      reorder_voice_groups: {
        Args: {
          ordered_ids: string[];
        };
        Returns: undefined;
      };
      create_ensemble_voice_group: {
        Args: {
          target_ensemble_id: string;
          target_name: string;
          target_short_name?: string | null;
        };
        Returns: string;
      };
      update_ensemble_voice_group: {
        Args: {
          target_ensemble_id: string;
          target_voice_group_id: string;
          target_name: string;
          target_short_name?: string | null;
        };
        Returns: undefined;
      };
      set_ensemble_voice_group_active: {
        Args: {
          target_ensemble_id: string;
          target_voice_group_id: string;
          target_is_active: boolean;
        };
        Returns: undefined;
      };
      reorder_ensemble_voice_groups: {
        Args: {
          target_ensemble_id: string;
          ordered_ids: string[];
        };
        Returns: undefined;
      };
      delete_ensemble_voice_group: {
        Args: {
          target_ensemble_id: string;
          target_voice_group_id: string;
        };
        Returns: undefined;
      };
      assign_organization_membership_to_ensemble: {
        Args: {
          target_ensemble_id: string;
          target_organization_membership_id: string;
          target_voice_group_id?: string | null;
        };
        Returns: string;
      };
      set_ensemble_membership_voice_group: {
        Args: {
          target_ensemble_id: string;
          target_organization_membership_id: string;
          target_voice_group_id?: string | null;
        };
        Returns: undefined;
      };
      remove_organization_membership_from_ensemble: {
        Args: {
          target_ensemble_id: string;
          target_organization_membership_id: string;
        };
        Returns: undefined;
      };
      associate_piece_with_ensemble: {
        Args: {
          target_ensemble_id: string;
          target_piece_id: string;
        };
        Returns: string;
      };
      archive_ensemble_piece: {
        Args: {
          target_ensemble_id: string;
          target_piece_id: string;
        };
        Returns: undefined;
      };
      reorder_ensemble_pieces: {
        Args: {
          target_ensemble_id: string;
          ordered_piece_ids: string[];
        };
        Returns: undefined;
      };
      set_ensemble_piece_file_audience: {
        Args: {
          target_ensemble_id: string;
          target_piece_id: string;
          target_piece_file_id: string;
          target_audience_scope: AudienceScope;
          target_voice_group_ids: string[];
        };
        Returns: string;
      };
      save_musicxml_part_mappings: {
        Args: {
          target_piece_file_id: string;
          target_source_revision: string;
          target_mappings: Json;
        };
        Returns: undefined;
      };
      set_project_ensembles: {
        Args: {
          target_project_id: string;
          target_ensemble_ids: string[];
        };
        Returns: undefined;
      };
      create_piece_with_ensembles: {
        Args: {
          target_title: string;
          target_slug: string;
          target_composer: string | null;
          target_arranger: string | null;
          target_category: string;
          target_status: string;
          target_practice_note: string | null;
          target_is_visible: boolean;
          target_project_ids: string[];
          target_ensemble_ids: string[];
        };
        Returns: string;
      };
      save_rehearsal_with_audience: {
        Args: {
          target_ensemble_id: string;
          target_id: string | null;
          target_starts_at: string;
          target_ends_at: string | null;
          target_type: RehearsalType;
          target_location: string | null;
          target_planned_notes: string | null;
          target_is_cancelled: boolean;
          target_audience_scope: AudienceScope;
          target_voice_group_ids: string[];
        };
        Returns: string;
      };
      save_rehearsal_wrap_up: {
        Args: {
          target_archive_summary: string | null;
          target_assignments: Json;
          target_ensemble_id: string;
          target_piece_ids: string[];
          target_rehearsal_id: string;
          target_sections: Json;
        };
        Returns: Json;
      };
      save_rehearsal_wrap_up_details: {
        Args: {
          target_notes: Json;
          target_attendance: Json;
          target_archive_summary: string | null;
          target_assignments: Json;
          target_ensemble_id: string;
          target_piece_ids: string[];
          target_rehearsal_id: string;
          target_sections: Json;
        };
        Returns: Json;
      };
      create_rehearsal_batch_with_audience: {
        Args: {
          target_ensemble_id: string;
          target_starts_at: string[];
          target_ends_at: Array<string | null>;
          target_type: RehearsalType;
          target_location: string | null;
          target_planned_notes: string | null;
          target_audience_scope: AudienceScope;
          target_voice_group_ids: string[];
        };
        Returns: string[];
      };
      record_meaningful_activity: {
        Args: {
          target_activity_type: string;
          target_resource_type?: string | null;
          target_resource_id?: string | null;
        };
        Returns: undefined;
      };
      complete_practice_assignment: {
        Args: {
          target_ensemble_id: string;
          target_assignment_id: string;
        };
        Returns: undefined;
      };
      save_practice_assignment_with_audience: {
        Args: {
          target_ensemble_id: string;
          target_id: string | null;
          target_title: string;
          target_description: string | null;
          target_due_at: string | null;
          target_piece_id: string | null;
          target_rehearsal_id: string | null;
          target_is_active: boolean;
          target_audience_scope: string;
          target_voice_group_ids: string[];
        };
        Returns: string;
      };
      save_practice_assignment_with_loop: {
        Args: {
          target_ensemble_id: string;
          target_id: string | null;
          target_title: string;
          target_description: string | null;
          target_due_at: string | null;
          target_piece_id: string | null;
          target_rehearsal_id: string | null;
          target_is_active: boolean;
          target_audience_scope: string;
          target_voice_group_ids: string[];
          target_practice_section_id: string | null;
        };
        Returns: string;
      };
      reorder_learning_resources: {
        Args: {
          target_category: string;
          ordered_ids: string[];
        };
        Returns: undefined;
      };
      reorder_piece_files: {
        Args: {
          target_piece_id: string;
          target_file_type: string;
          ordered_ids: string[];
        };
        Returns: undefined;
      };
      reorder_piece_reference_recordings: {
        Args: {
          target_piece_id: string;
          ordered_ids: string[];
        };
        Returns: undefined;
      };
      get_admin_engagement_overview: {
        Args: Record<string, never>;
        Returns: {
          active_member_count: number;
          active_this_week: number;
          active_this_month: number;
        }[];
      };
      import_measure_time_maps: {
        Args: {
          target_piece_id: string;
          target_audio_file_ids: string[];
          target_playback_order_string: string | null;
          target_entries: Json;
          target_loop_end_trim_ms?: number;
          target_reference_bpm?: number | null;
        };
        Returns: string[];
      };
      import_bulk_playback_set: {
        Args: {
          target_piece_id: string;
          target_ensemble_id: string;
          target_mode: "traditional" | "mixer_ready";
          target_name: string;
          target_idempotency_key: string;
          target_tracks: Json;
          target_existing_measure_map_id?: string | null;
          target_measure_map?: Json | null;
        };
        Returns: Json;
      };
      rollback_bulk_playback_set: {
        Args: {
          target_playback_set_id: string;
        };
        Returns: boolean;
      };
      // Privacy-safe deletion. These are the PostgREST transports
      // for the privileged global identity deletion worker and are granted to
      // service_role alone -- no choir principal holds EXECUTE on any of them,
      // and scripts/global-auth-identity-deletion-check.mjs fails CI if any
      // shipped module outside lib/privileged/ names them.
      claim_auth_identity_deletion_batch: {
        Args: { batch_limit?: number };
        Returns: {
          claimed_attempt_count: number;
          claimed_claim_token: string;
          claimed_user_id: string;
        }[];
      };
      revalidate_auth_identity_deletion_claim: {
        Args: { target_claim_token: string; target_user_id: string };
        Returns: string | null;
      };
      record_auth_identity_deletion_result: {
        Args: {
          target_claim_token: string;
          target_outcome: string;
          target_reason_code?: string;
          target_user_id: string;
        };
        Returns: boolean;
      };
      enqueue_orphaned_auth_identity: {
        Args: { target_user_id: string };
        Returns: boolean;
      };
      get_auth_identity_deletion_dry_run_summary: {
        Args: Record<string, never>;
        Returns: {
          blocked_rows: number;
          dependency_release_gate_green: boolean;
          due_rows: number;
          eligible_rows: number;
          pending_rows: number;
          queue_rows: number;
          within_attempt_budget_rows: number;
        }[];
      };
      // Privacy-safe deletion, Batch D. Both take no argument at all: they
      // resolve their subject from the verified auth context, which is what
      // makes "no caller can target another account" a property of the
      // signature rather than of a check inside a body.
      request_account_deletion: {
        Args: Record<string, never>;
        Returns: {
          outcome: string;
          blocking_reason: string | null;
        }[];
      };
      current_account_deletion_state: {
        Args: Record<string, never>;
        Returns: {
          deletion_pending: boolean;
          status: string | null;
          requested_at: string | null;
        }[];
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

type GeneratedDatabase = import("./database.generated").Database;
type GeneratedExtensionTables = Pick<
  GeneratedDatabase["public"]["Tables"],
  | "practice_assignment_completions"
  | "concert_program_items"
  | "ensemble_practice_section_audiences"
  | "ensemble_practice_section_voice_groups"
  | "pdf_annotation_layers"
  | "guided_practice_settings"
  | "rehearsal_private_notes"
>;
type GeneratedConcertFunctions = Pick<
  GeneratedDatabase["public"]["Functions"],
  | "get_authorized_piece_file_sizes"
  | "replace_concert_program"
  | "set_ensemble_practice_section_audiences"
>;

// Preserve established application-level narrowing while sourcing extension
// tables from the generated full-tip database types.
export type Database = Omit<ManualDatabase, "public"> & {
  public: Omit<ManualDatabase["public"], "Tables" | "Functions"> & {
    Tables: ManualDatabase["public"]["Tables"] & GeneratedExtensionTables;
    Functions: ManualDatabase["public"]["Functions"] & GeneratedConcertFunctions;
  };
};

export type Profile = Database["public"]["Tables"]["profiles"]["Row"];
export type Organization =
  Database["public"]["Tables"]["choir"]["Row"];
export type OrganizationMembership =
  Database["public"]["Tables"]["organization_memberships"]["Row"];
export type Ensemble = Database["public"]["Tables"]["ensembles"]["Row"];
export type EnsembleMembership =
  Database["public"]["Tables"]["ensemble_memberships"]["Row"];
export type EnsemblePiece =
  Database["public"]["Tables"]["ensemble_pieces"]["Row"];
export type EnsemblePieceFileAudience =
  Database["public"]["Tables"]["ensemble_piece_file_audiences"]["Row"];
export type EnsemblePieceFileVoiceGroup =
  Database["public"]["Tables"]["ensemble_piece_file_voice_groups"]["Row"];
export type EnsemblePracticeSectionAudience =
  Database["public"]["Tables"]["ensemble_practice_section_audiences"]["Row"];
export type EnsemblePracticeSectionVoiceGroup =
  Database["public"]["Tables"]["ensemble_practice_section_voice_groups"]["Row"];
export type OrganizationAuditEvent =
  Database["public"]["Tables"]["organization_audit_events"]["Row"];
export type ChoirInvitation =
  Database["public"]["Tables"]["choir_invitations"]["Row"];
export type OrganizationSettings =
  Database["public"]["Tables"]["organization_settings"]["Row"];
export type VoiceGroup = Database["public"]["Tables"]["voice_groups"]["Row"];
export type RehearsalVoiceGroup =
  Database["public"]["Tables"]["rehearsal_voice_groups"]["Row"];
export type PracticeAssignmentVoiceGroup =
  Database["public"]["Tables"]["practice_assignment_voice_groups"]["Row"];
export type PracticeSectionVoiceGroup =
  Database["public"]["Tables"]["practice_section_voice_groups"]["Row"];
export type PieceFileVoiceGroup =
  Database["public"]["Tables"]["piece_file_voice_groups"]["Row"];
export type VisibleVoiceGroupMember =
  Database["public"]["Functions"]["get_visible_ensemble_voice_group_members"]["Returns"][number];
export type Piece = Database["public"]["Tables"]["pieces"]["Row"];
export type PieceFile = Database["public"]["Tables"]["piece_files"]["Row"];
export type MusicXmlPlaybackAnalysis =
  Pick<Database["public"]["Tables"]["musicxml_playback_analyses"]["Row"],
    "source_revision" | "schema_version" | "compiler_version" | "status" |
    "playable" | "reasons" | "warnings" | "detected_parts" | "analyzed_at">;
export type MusicXmlPartMappingRow =
  Database["public"]["Tables"]["musicxml_part_mappings"]["Row"];
export type PdfAnnotationRow =
  Database["public"]["Tables"]["pdf_annotations"]["Row"];
export type PlaybackSet = Database["public"]["Tables"]["playback_sets"]["Row"];
export type PlaybackTrack = Database["public"]["Tables"]["playback_tracks"]["Row"];
export type Rehearsal = Database["public"]["Tables"]["rehearsals"]["Row"];
export type CalendarEvent = Database["public"]["Tables"]["calendar_events"]["Row"];
export type CalendarRetentionPolicy =
  Database["public"]["Tables"]["calendar_retention_policy"]["Row"];
export type Project = Database["public"]["Tables"]["projects"]["Row"];
export type ConcertProgramItem =
  Database["public"]["Tables"]["concert_program_items"]["Row"];
export type ProjectEnsemble =
  Database["public"]["Tables"]["project_ensembles"]["Row"];
export type ProjectPiece = Database["public"]["Tables"]["project_pieces"]["Row"];
export type Recording = Database["public"]["Tables"]["recordings"]["Row"];
export type PieceReferenceRecording =
  Database["public"]["Tables"]["piece_reference_recordings"]["Row"];
export type RehearsalPiece = Database["public"]["Tables"]["rehearsal_pieces"]["Row"];
export type RehearsalPracticeSection =
  Database["public"]["Tables"]["rehearsal_practice_sections"]["Row"];
export type RehearsalAttendance =
  Database["public"]["Tables"]["rehearsal_attendance"]["Row"];
export type PracticeAssignment =
  Database["public"]["Tables"]["practice_assignments"]["Row"];
export type PracticeSection =
  Database["public"]["Tables"]["practice_sections"]["Row"];
export type MeasureTimeMap =
  Database["public"]["Tables"]["measure_time_maps"]["Row"];
export type MeasureTimeMapEntry =
  Database["public"]["Tables"]["measure_time_map_entries"]["Row"];
export type UserPieceActivity =
  Database["public"]["Tables"]["user_piece_activity"]["Row"];
export type UserActivitySummary =
  Database["public"]["Tables"]["user_activity_summary"]["Row"];
export type UserResourceActivity =
  Database["public"]["Tables"]["user_resource_activity"]["Row"];
export type LearningResource =
  Database["public"]["Tables"]["learning_resources"]["Row"];
