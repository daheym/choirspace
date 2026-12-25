export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  public: {
    Tables: {
      bulk_member_operation_rows: {
        Row: {
          email_normalized: string
          message: string | null
          operation_id: string
          row_id: string
          status: string
          updated_at: string
        }
        Insert: {
          email_normalized: string
          message?: string | null
          operation_id: string
          row_id: string
          status: string
          updated_at?: string
        }
        Update: {
          email_normalized?: string
          message?: string | null
          operation_id?: string
          row_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bulk_member_operation_rows_operation_id_fkey"
            columns: ["operation_id"]
            isOneToOne: false
            referencedRelation: "bulk_member_operations"
            referencedColumns: ["id"]
          },
        ]
      }
      bulk_member_operations: {
        Row: {
          actor_membership_id: string
          created_at: string
          id: string
          lease_id: string | null
          lease_until: string
          rows: Json
        }
        Insert: {
          actor_membership_id: string
          created_at?: string
          id: string
          lease_id?: string | null
          lease_until?: string
          rows: Json
        }
        Update: {
          actor_membership_id?: string
          created_at?: string
          id?: string
          lease_id?: string | null
          lease_until?: string
          rows?: Json
        }
        Relationships: [
          {
            foreignKeyName: "bulk_member_operations_actor_membership_id_fkey"
            columns: ["actor_membership_id"]
            isOneToOne: false
            referencedRelation: "organization_memberships"
            referencedColumns: ["id"]
          },
        ]
      }
      calendar_events: {
        Row: {
          archived_at: string | null
          created_at: string | null
          description: string | null
          ends_at: string | null
          event_type: string
          id: string
          is_cancelled: boolean
          location: string | null
          member_hidden_at: string | null
          starts_at: string
          title: string
          updated_at: string | null
          visibility: string
        }
        Insert: {
          archived_at?: string | null
          created_at?: string | null
          description?: string | null
          ends_at?: string | null
          event_type?: string
          id?: string
          is_cancelled?: boolean
          location?: string | null
          member_hidden_at?: string | null
          starts_at: string
          title: string
          updated_at?: string | null
          visibility?: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string | null
          description?: string | null
          ends_at?: string | null
          event_type?: string
          id?: string
          is_cancelled?: boolean
          location?: string | null
          member_hidden_at?: string | null
          starts_at?: string
          title?: string
          updated_at?: string | null
          visibility?: string
        }
        Relationships: []
      }
      calendar_retention_policy: {
        Row: {
          admin_delete_before: string | null
          archive_before: string | null
          created_at: string | null
          id: boolean
          member_hide_before: string | null
          updated_at: string | null
        }
        Insert: {
          admin_delete_before?: string | null
          archive_before?: string | null
          created_at?: string | null
          id?: boolean
          member_hide_before?: string | null
          updated_at?: string | null
        }
        Update: {
          admin_delete_before?: string | null
          archive_before?: string | null
          created_at?: string | null
          id?: boolean
          member_hide_before?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      calendar_subscription_tokens: {
        Row: {
          created_at: string
          id: string
          last_rotated_at: string
          organization_membership_id: string
          revoked_at: string | null
          token_ciphertext: string
          token_hash: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          last_rotated_at?: string
          organization_membership_id: string
          revoked_at?: string | null
          token_ciphertext: string
          token_hash: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          last_rotated_at?: string
          organization_membership_id?: string
          revoked_at?: string | null
          token_ciphertext?: string
          token_hash?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendar_subscription_tokens_membership_fkey"
            columns: ["organization_membership_id"]
            isOneToOne: true
            referencedRelation: "organization_memberships"
            referencedColumns: ["id"]
          },
        ]
      }
      choir: {
        Row: {
          admins_can_manage_admins: boolean
          created_at: string
          id: string
          name: string
          slug: string
          status: string
          updated_at: string
        }
        Insert: {
          admins_can_manage_admins?: boolean
          created_at?: string
          id: string
          name: string
          slug: string
          status: string
          updated_at?: string
        }
        Update: {
          admins_can_manage_admins?: boolean
          created_at?: string
          id?: string
          name?: string
          slug?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      choir_invitation_ensemble_assignments: {
        Row: {
          created_at: string
          ensemble_id: string
          id: string
          invitation_id: string
          voice_group_id: string | null
        }
        Insert: {
          created_at?: string
          ensemble_id: string
          id?: string
          invitation_id: string
          voice_group_id?: string | null
        }
        Update: {
          created_at?: string
          ensemble_id?: string
          id?: string
          invitation_id?: string
          voice_group_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "choir_invitation_ensemble_assignments_ensemble_fkey"
            columns: ["ensemble_id"]
            isOneToOne: false
            referencedRelation: "ensembles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "choir_invitation_ensemble_assignments_invitation_fkey"
            columns: ["invitation_id"]
            isOneToOne: false
            referencedRelation: "choir_invitations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "choir_invitation_ensemble_assignments_voice_group_fkey"
            columns: ["ensemble_id", "voice_group_id"]
            isOneToOne: false
            referencedRelation: "voice_groups"
            referencedColumns: ["ensemble_id", "id"]
          },
        ]
      }
      choir_invitations: {
        Row: {
          accepted_at: string | null
          auth_user_id: string | null
          cancelled_at: string | null
          created_at: string
          delivery_error: string | null
          delivery_kind: string | null
          delivery_status: string
          display_name: string | null
          email_normalized: string
          expires_at: string | null
          guest_access_expires_at: string | null
          guest_can_view_sheet_music: boolean
          id: string
          intended_role: string
          intended_status: string
          invited_at: string
          invited_by: string | null
          last_sent_at: string | null
          onboarding_method: string
          pii_redacted_at: string | null
          requires_password_setup: boolean
          retry_count: number
          updated_at: string
        }
        Insert: {
          accepted_at?: string | null
          auth_user_id?: string | null
          cancelled_at?: string | null
          created_at?: string
          delivery_error?: string | null
          delivery_kind?: string | null
          delivery_status?: string
          display_name?: string | null
          email_normalized: string
          expires_at?: string | null
          guest_access_expires_at?: string | null
          guest_can_view_sheet_music?: boolean
          id?: string
          intended_role: string
          intended_status?: string
          invited_at?: string
          invited_by?: string | null
          last_sent_at?: string | null
          onboarding_method: string
          pii_redacted_at?: string | null
          requires_password_setup?: boolean
          retry_count?: number
          updated_at?: string
        }
        Update: {
          accepted_at?: string | null
          auth_user_id?: string | null
          cancelled_at?: string | null
          created_at?: string
          delivery_error?: string | null
          delivery_kind?: string | null
          delivery_status?: string
          display_name?: string | null
          email_normalized?: string
          expires_at?: string | null
          guest_access_expires_at?: string | null
          guest_can_view_sheet_music?: boolean
          id?: string
          intended_role?: string
          intended_status?: string
          invited_at?: string
          invited_by?: string | null
          last_sent_at?: string | null
          onboarding_method?: string
          pii_redacted_at?: string | null
          requires_password_setup?: boolean
          retry_count?: number
          updated_at?: string
        }
        Relationships: []
      }
      concert_program_items: {
        Row: {
          concert_id: string
          created_at: string
          id: string
          is_encore: boolean
          item_type: string
          piece_id: string | null
          sort_order: number
          title: string | null
          updated_at: string
        }
        Insert: {
          concert_id: string
          created_at?: string
          id?: string
          is_encore?: boolean
          item_type: string
          piece_id?: string | null
          sort_order: number
          title?: string | null
          updated_at?: string
        }
        Update: {
          concert_id?: string
          created_at?: string
          id?: string
          is_encore?: boolean
          item_type?: string
          piece_id?: string | null
          sort_order?: number
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "concert_program_items_concert_fkey"
            columns: ["concert_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "concert_program_items_piece_fkey"
            columns: ["piece_id"]
            isOneToOne: false
            referencedRelation: "pieces"
            referencedColumns: ["id"]
          },
        ]
      }
      ensemble_memberships: {
        Row: {
          created_at: string
          ensemble_id: string
          id: string
          organization_membership_id: string
          updated_at: string
          voice_group_id: string | null
        }
        Insert: {
          created_at?: string
          ensemble_id: string
          id?: string
          organization_membership_id: string
          updated_at?: string
          voice_group_id?: string | null
        }
        Update: {
          created_at?: string
          ensemble_id?: string
          id?: string
          organization_membership_id?: string
          updated_at?: string
          voice_group_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ensemble_memberships_organization_ensemble_fkey"
            columns: ["ensemble_id"]
            isOneToOne: false
            referencedRelation: "ensembles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ensemble_memberships_organization_ensemble_voice_group_fkey"
            columns: ["ensemble_id", "voice_group_id"]
            isOneToOne: false
            referencedRelation: "voice_groups"
            referencedColumns: ["ensemble_id", "id"]
          },
          {
            foreignKeyName: "ensemble_memberships_organization_membership_fkey"
            columns: ["organization_membership_id"]
            isOneToOne: false
            referencedRelation: "organization_memberships"
            referencedColumns: ["id"]
          },
        ]
      }
      ensemble_piece_file_audiences: {
        Row: {
          audience_scope: string
          created_at: string
          ensemble_id: string
          ensemble_piece_id: string
          id: string
          piece_file_id: string
          piece_id: string
          updated_at: string
        }
        Insert: {
          audience_scope?: string
          created_at?: string
          ensemble_id: string
          ensemble_piece_id: string
          id?: string
          piece_file_id: string
          piece_id: string
          updated_at?: string
        }
        Update: {
          audience_scope?: string
          created_at?: string
          ensemble_id?: string
          ensemble_piece_id?: string
          id?: string
          piece_file_id?: string
          piece_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ensemble_piece_file_audiences_ensemble_piece_fkey"
            columns: ["ensemble_id", "ensemble_piece_id", "piece_id"]
            isOneToOne: false
            referencedRelation: "ensemble_pieces"
            referencedColumns: ["ensemble_id", "id", "piece_id"]
          },
          {
            foreignKeyName: "ensemble_piece_file_audiences_piece_file_fkey"
            columns: ["piece_id", "piece_file_id"]
            isOneToOne: false
            referencedRelation: "piece_files"
            referencedColumns: ["piece_id", "id"]
          },
        ]
      }
      ensemble_piece_file_voice_groups: {
        Row: {
          audience_id: string
          created_at: string
          ensemble_id: string
          voice_group_id: string
        }
        Insert: {
          audience_id: string
          created_at?: string
          ensemble_id: string
          voice_group_id: string
        }
        Update: {
          audience_id?: string
          created_at?: string
          ensemble_id?: string
          voice_group_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ensemble_piece_file_voice_groups_audience_fkey"
            columns: ["ensemble_id", "audience_id"]
            isOneToOne: false
            referencedRelation: "ensemble_piece_file_audiences"
            referencedColumns: ["ensemble_id", "id"]
          },
          {
            foreignKeyName: "ensemble_piece_file_voice_groups_voice_group_fkey"
            columns: ["ensemble_id", "voice_group_id"]
            isOneToOne: false
            referencedRelation: "voice_groups"
            referencedColumns: ["ensemble_id", "id"]
          },
        ]
      }
      ensemble_pieces: {
        Row: {
          created_at: string
          ensemble_id: string
          id: string
          piece_id: string
          sort_order: number
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          ensemble_id: string
          id?: string
          piece_id: string
          sort_order?: number
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          ensemble_id?: string
          id?: string
          piece_id?: string
          sort_order?: number
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ensemble_pieces_organization_ensemble_fkey"
            columns: ["ensemble_id"]
            isOneToOne: false
            referencedRelation: "ensembles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ensemble_pieces_organization_piece_fkey"
            columns: ["piece_id"]
            isOneToOne: false
            referencedRelation: "pieces"
            referencedColumns: ["id"]
          },
        ]
      }
      ensemble_practice_section_audiences: {
        Row: {
          audience_scope: string
          created_at: string
          ensemble_id: string
          ensemble_piece_id: string
          id: string
          is_active: boolean
          piece_id: string
          practice_section_id: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          audience_scope?: string
          created_at?: string
          ensemble_id: string
          ensemble_piece_id: string
          id?: string
          is_active?: boolean
          piece_id: string
          practice_section_id: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          audience_scope?: string
          created_at?: string
          ensemble_id?: string
          ensemble_piece_id?: string
          id?: string
          is_active?: boolean
          piece_id?: string
          practice_section_id?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ensemble_practice_section_audiences_ensemble_piece_fkey"
            columns: ["ensemble_id", "ensemble_piece_id", "piece_id"]
            isOneToOne: false
            referencedRelation: "ensemble_pieces"
            referencedColumns: ["ensemble_id", "id", "piece_id"]
          },
          {
            foreignKeyName: "ensemble_practice_section_audiences_section_fkey"
            columns: ["piece_id", "practice_section_id"]
            isOneToOne: false
            referencedRelation: "practice_sections"
            referencedColumns: ["piece_id", "id"]
          },
        ]
      }
      ensemble_practice_section_voice_groups: {
        Row: {
          audience_id: string
          created_at: string
          ensemble_id: string
          voice_group_id: string
        }
        Insert: {
          audience_id: string
          created_at?: string
          ensemble_id: string
          voice_group_id: string
        }
        Update: {
          audience_id?: string
          created_at?: string
          ensemble_id?: string
          voice_group_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ensemble_practice_section_voice_groups_audience_fkey"
            columns: ["ensemble_id", "audience_id"]
            isOneToOne: false
            referencedRelation: "ensemble_practice_section_audiences"
            referencedColumns: ["ensemble_id", "id"]
          },
          {
            foreignKeyName: "ensemble_practice_section_voice_groups_voice_group_fkey"
            columns: ["ensemble_id", "voice_group_id"]
            isOneToOne: false
            referencedRelation: "voice_groups"
            referencedColumns: ["ensemble_id", "id"]
          },
        ]
      }
      ensembles: {
        Row: {
          created_at: string
          id: string
          name: string
          short_name: string | null
          sort_order: number
          status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          short_name?: string | null
          sort_order?: number
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          short_name?: string | null
          sort_order?: number
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      guided_practice_settings: {
        Row: {
          ensemble_id: string
          settings: Json
        }
        Insert: {
          ensemble_id: string
          settings: Json
        }
        Update: {
          ensemble_id?: string
          settings?: Json
        }
        Relationships: [
          {
            foreignKeyName: "guided_practice_settings_ensemble_fkey"
            columns: ["ensemble_id"]
            isOneToOne: true
            referencedRelation: "ensembles"
            referencedColumns: ["id"]
          },
        ]
      }
      learning_resources: {
        Row: {
          allow_looping: boolean
          allow_transposition: boolean
          audio_file_path: string | null
          category: string
          created_at: string | null
          default_tempo_bpm: number
          default_transpose_semitones: number
          default_warmup_direction: string
          description: string | null
          difficulty: string | null
          estimated_minutes: number | null
          external_url: string | null
          file_path: string | null
          id: string
          is_first_step: boolean
          is_visible: boolean | null
          max_transpose_semitones: number
          min_transpose_semitones: number
          musicxml_file_path: string | null
          musicxml_renderer: string
          resource_type: string | null
          slug: string
          sort_order: number | null
          title: string
          updated_at: string | null
          youtube_video_id: string | null
        }
        Insert: {
          allow_looping?: boolean
          allow_transposition?: boolean
          audio_file_path?: string | null
          category: string
          created_at?: string | null
          default_tempo_bpm?: number
          default_transpose_semitones?: number
          default_warmup_direction?: string
          description?: string | null
          difficulty?: string | null
          estimated_minutes?: number | null
          external_url?: string | null
          file_path?: string | null
          id?: string
          is_first_step?: boolean
          is_visible?: boolean | null
          max_transpose_semitones?: number
          min_transpose_semitones?: number
          musicxml_file_path?: string | null
          musicxml_renderer?: string
          resource_type?: string | null
          slug: string
          sort_order?: number | null
          title: string
          updated_at?: string | null
          youtube_video_id?: string | null
        }
        Update: {
          allow_looping?: boolean
          allow_transposition?: boolean
          audio_file_path?: string | null
          category?: string
          created_at?: string | null
          default_tempo_bpm?: number
          default_transpose_semitones?: number
          default_warmup_direction?: string
          description?: string | null
          difficulty?: string | null
          estimated_minutes?: number | null
          external_url?: string | null
          file_path?: string | null
          id?: string
          is_first_step?: boolean
          is_visible?: boolean | null
          max_transpose_semitones?: number
          min_transpose_semitones?: number
          musicxml_file_path?: string | null
          musicxml_renderer?: string
          resource_type?: string | null
          slug?: string
          sort_order?: number | null
          title?: string
          updated_at?: string | null
          youtube_video_id?: string | null
        }
        Relationships: []
      }
      measure_time_map_entries: {
        Row: {
          created_at: string
          duration_seconds: number | null
          end_seconds: number | null
          external_measure: string | null
          id: string
          internal_measure: number
          map_id: string
          needs_review: boolean
          occurrence: number
          play_index: number
          start_seconds: number | null
        }
        Insert: {
          created_at?: string
          duration_seconds?: number | null
          end_seconds?: number | null
          external_measure?: string | null
          id?: string
          internal_measure: number
          map_id: string
          needs_review?: boolean
          occurrence?: number
          play_index: number
          start_seconds?: number | null
        }
        Update: {
          created_at?: string
          duration_seconds?: number | null
          end_seconds?: number | null
          external_measure?: string | null
          id?: string
          internal_measure?: number
          map_id?: string
          needs_review?: boolean
          occurrence?: number
          play_index?: number
          start_seconds?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "measure_time_map_entries_organization_map_fkey"
            columns: ["map_id"]
            isOneToOne: false
            referencedRelation: "measure_time_maps"
            referencedColumns: ["id"]
          },
        ]
      }
      measure_time_maps: {
        Row: {
          audio_file_id: string
          created_at: string
          entry_count: number
          has_review_items: boolean
          id: string
          imported_at: string
          imported_by: string | null
          is_active: boolean
          loop_end_trim_ms: number
          piece_id: string
          playback_order_string: string | null
          reference_bpm: number | null
          source: string
        }
        Insert: {
          audio_file_id: string
          created_at?: string
          entry_count?: number
          has_review_items?: boolean
          id?: string
          imported_at?: string
          imported_by?: string | null
          is_active?: boolean
          loop_end_trim_ms?: number
          piece_id: string
          playback_order_string?: string | null
          reference_bpm?: number | null
          source?: string
        }
        Update: {
          audio_file_id?: string
          created_at?: string
          entry_count?: number
          has_review_items?: boolean
          id?: string
          imported_at?: string
          imported_by?: string | null
          is_active?: boolean
          loop_end_trim_ms?: number
          piece_id?: string
          playback_order_string?: string | null
          reference_bpm?: number | null
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "measure_time_maps_organization_piece_audio_file_fkey"
            columns: ["piece_id", "audio_file_id"]
            isOneToOne: false
            referencedRelation: "piece_files"
            referencedColumns: ["piece_id", "id"]
          },
          {
            foreignKeyName: "measure_time_maps_organization_piece_fkey"
            columns: ["piece_id"]
            isOneToOne: false
            referencedRelation: "pieces"
            referencedColumns: ["id"]
          },
        ]
      }
      musicxml_part_mappings: {
        Row: {
          created_at: string
          piece_file_id: string
          role: string
          source_part_id: string
          source_revision: string
          updated_at: string
          voice_group_id: string | null
        }
        Insert: {
          created_at?: string
          piece_file_id: string
          role: string
          source_part_id: string
          source_revision: string
          updated_at?: string
          voice_group_id?: string | null
        }
        Update: {
          created_at?: string
          piece_file_id?: string
          role?: string
          source_part_id?: string
          source_revision?: string
          updated_at?: string
          voice_group_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "musicxml_part_mappings_file_revision_fkey"
            columns: ["piece_file_id", "source_revision"]
            isOneToOne: false
            referencedRelation: "piece_files"
            referencedColumns: ["id", "storage_path"]
          },
          {
            foreignKeyName: "musicxml_part_mappings_voice_group_fkey"
            columns: ["voice_group_id"]
            isOneToOne: false
            referencedRelation: "voice_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      musicxml_playback_analyses: {
        Row: {
          analysis_error_code: string | null
          analyzed_at: string
          compiler_version: string
          detected_parts: Json
          piece_file_id: string
          playable: boolean
          reasons: string[]
          schema_version: number
          source_revision: string
          status: string
          updated_at: string
          warnings: string[]
        }
        Insert: {
          analysis_error_code?: string | null
          analyzed_at?: string
          compiler_version: string
          detected_parts?: Json
          piece_file_id: string
          playable: boolean
          reasons?: string[]
          schema_version: number
          source_revision: string
          status: string
          updated_at?: string
          warnings?: string[]
        }
        Update: {
          analysis_error_code?: string | null
          analyzed_at?: string
          compiler_version?: string
          detected_parts?: Json
          piece_file_id?: string
          playable?: boolean
          reasons?: string[]
          schema_version?: number
          source_revision?: string
          status?: string
          updated_at?: string
          warnings?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "musicxml_playback_analyses_file_revision_fkey"
            columns: ["piece_file_id", "source_revision"]
            isOneToOne: false
            referencedRelation: "piece_files"
            referencedColumns: ["id", "storage_path"]
          },
        ]
      }
      organization_audit_events: {
        Row: {
          action: string
          actor_membership_id: string | null
          actor_user_id: string | null
          id: string
          metadata: Json
          occurred_at: string
          target_id: string | null
          target_type: string
        }
        Insert: {
          action: string
          actor_membership_id?: string | null
          actor_user_id?: string | null
          id?: string
          metadata?: Json
          occurred_at?: string
          target_id?: string | null
          target_type: string
        }
        Update: {
          action?: string
          actor_membership_id?: string | null
          actor_user_id?: string | null
          id?: string
          metadata?: Json
          occurred_at?: string
          target_id?: string | null
          target_type?: string
        }
        Relationships: []
      }
      organization_memberships: {
        Row: {
          account_setup_status: string
          approved_at: string | null
          approved_by: string | null
          created_at: string
          deactivated_at: string | null
          deactivated_by: string | null
          deactivation_reason: string | null
          display_name: string | null
          email_normalized: string | null
          guest_access_expires_at: string | null
          guest_can_view_sheet_music: boolean
          id: string
          onboarding_method: string
          reject_reason: string | null
          rejected_at: string | null
          rejected_by: string | null
          role: string
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          account_setup_status: string
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          deactivated_at?: string | null
          deactivated_by?: string | null
          deactivation_reason?: string | null
          display_name?: string | null
          email_normalized?: string | null
          guest_access_expires_at?: string | null
          guest_can_view_sheet_music?: boolean
          id: string
          onboarding_method: string
          reject_reason?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          role: string
          status: string
          updated_at?: string
          user_id: string
        }
        Update: {
          account_setup_status?: string
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          deactivated_at?: string | null
          deactivated_by?: string | null
          deactivation_reason?: string | null
          display_name?: string | null
          email_normalized?: string | null
          guest_access_expires_at?: string | null
          guest_can_view_sheet_music?: boolean
          id?: string
          onboarding_method?: string
          reject_reason?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          role?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      organization_settings: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          locale: string | null
          logo_path: string | null
          organization_name: string
          organization_short_name: string | null
          timezone: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          locale?: string | null
          logo_path?: string | null
          organization_name: string
          organization_short_name?: string | null
          timezone?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          locale?: string | null
          logo_path?: string | null
          organization_name?: string
          organization_short_name?: string | null
          timezone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_settings_organization_fkey"
            columns: ["id"]
            isOneToOne: true
            referencedRelation: "choir"
            referencedColumns: ["id"]
          },
        ]
      }
      pdf_annotation_layers: {
        Row: {
          created_at: string
          created_by_user_id: string
          id: string
          layer_type: string
          learning_resource_id: string | null
          owner_user_id: string | null
          piece_file_id: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by_user_id: string
          id?: string
          layer_type: string
          learning_resource_id?: string | null
          owner_user_id?: string | null
          piece_file_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by_user_id?: string
          id?: string
          layer_type?: string
          learning_resource_id?: string | null
          owner_user_id?: string | null
          piece_file_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pdf_annotation_layers_file_fkey"
            columns: ["piece_file_id"]
            isOneToOne: false
            referencedRelation: "piece_files"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pdf_annotation_layers_learning_resource_fkey"
            columns: ["learning_resource_id"]
            isOneToOne: false
            referencedRelation: "learning_resources"
            referencedColumns: ["id"]
          },
        ]
      }
      pdf_annotations: {
        Row: {
          annotation_type: string
          created_at: string
          geometry: Json
          id: string
          layer_id: string
          learning_resource_id: string | null
          page_number: number
          piece_file_id: string | null
          style: Json
          updated_at: string
          user_id: string | null
        }
        Insert: {
          annotation_type: string
          created_at?: string
          geometry: Json
          id: string
          layer_id: string
          learning_resource_id?: string | null
          page_number: number
          piece_file_id?: string | null
          style: Json
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          annotation_type?: string
          created_at?: string
          geometry?: Json
          id?: string
          layer_id?: string
          learning_resource_id?: string | null
          page_number?: number
          piece_file_id?: string | null
          style?: Json
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pdf_annotations_layer_fkey"
            columns: ["piece_file_id", "layer_id"]
            isOneToOne: false
            referencedRelation: "pdf_annotation_layers"
            referencedColumns: ["piece_file_id", "id"]
          },
          {
            foreignKeyName: "pdf_annotations_learning_layer_fkey"
            columns: ["learning_resource_id", "layer_id"]
            isOneToOne: false
            referencedRelation: "pdf_annotation_layers"
            referencedColumns: ["learning_resource_id", "id"]
          },
          {
            foreignKeyName: "pdf_annotations_learning_resource_fkey"
            columns: ["learning_resource_id"]
            isOneToOne: false
            referencedRelation: "learning_resources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pdf_annotations_piece_file_fkey"
            columns: ["piece_file_id"]
            isOneToOne: false
            referencedRelation: "piece_files"
            referencedColumns: ["id"]
          },
        ]
      }
      piece_files: {
        Row: {
          created_at: string | null
          file_type: string
          id: string
          is_musicxml_playback: boolean
          is_musicxml_score_following: boolean
          is_sheet_music: boolean
          musicxml_default_tempo_bpm: number
          musicxml_max_tempo_bpm: number
          musicxml_min_tempo_bpm: number
          piece_id: string | null
          sort_order: number | null
          storage_path: string
          title: string
        }
        Insert: {
          created_at?: string | null
          file_type: string
          id?: string
          is_musicxml_playback?: boolean
          is_musicxml_score_following?: boolean
          is_sheet_music?: boolean
          musicxml_default_tempo_bpm?: number
          musicxml_max_tempo_bpm?: number
          musicxml_min_tempo_bpm?: number
          piece_id?: string | null
          sort_order?: number | null
          storage_path: string
          title: string
        }
        Update: {
          created_at?: string | null
          file_type?: string
          id?: string
          is_musicxml_playback?: boolean
          is_musicxml_score_following?: boolean
          is_sheet_music?: boolean
          musicxml_default_tempo_bpm?: number
          musicxml_max_tempo_bpm?: number
          musicxml_min_tempo_bpm?: number
          piece_id?: string | null
          sort_order?: number | null
          storage_path?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "piece_files_organization_piece_fkey"
            columns: ["piece_id"]
            isOneToOne: false
            referencedRelation: "pieces"
            referencedColumns: ["id"]
          },
        ]
      }
      piece_reference_recordings: {
        Row: {
          created_at: string | null
          description: string | null
          external_url: string | null
          id: string
          is_published: boolean | null
          piece_id: string | null
          recording_type: string
          sort_order: number | null
          storage_path: string | null
          title: string
          updated_at: string | null
          youtube_video_id: string | null
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          external_url?: string | null
          id?: string
          is_published?: boolean | null
          piece_id?: string | null
          recording_type?: string
          sort_order?: number | null
          storage_path?: string | null
          title: string
          updated_at?: string | null
          youtube_video_id?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          external_url?: string | null
          id?: string
          is_published?: boolean | null
          piece_id?: string | null
          recording_type?: string
          sort_order?: number | null
          storage_path?: string | null
          title?: string
          updated_at?: string | null
          youtube_video_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "piece_reference_recordings_organization_piece_fkey"
            columns: ["piece_id"]
            isOneToOne: false
            referencedRelation: "pieces"
            referencedColumns: ["id"]
          },
        ]
      }
      pieces: {
        Row: {
          arranger: string | null
          category: string
          composer: string | null
          created_at: string | null
          id: string
          is_visible: boolean | null
          practice_note: string | null
          project: string | null
          slug: string
          sort_order: number | null
          status: string | null
          title: string
          updated_at: string | null
        }
        Insert: {
          arranger?: string | null
          category?: string
          composer?: string | null
          created_at?: string | null
          id?: string
          is_visible?: boolean | null
          practice_note?: string | null
          project?: string | null
          slug: string
          sort_order?: number | null
          status?: string | null
          title: string
          updated_at?: string | null
        }
        Update: {
          arranger?: string | null
          category?: string
          composer?: string | null
          created_at?: string | null
          id?: string
          is_visible?: boolean | null
          practice_note?: string | null
          project?: string | null
          slug?: string
          sort_order?: number | null
          status?: string | null
          title?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      playback_sets: {
        Row: {
          created_at: string
          created_by: string | null
          ensemble_id: string
          id: string
          idempotency_key: string
          import_fingerprint: string
          measure_map_id: string | null
          mode: string
          name: string
          piece_id: string
          synchronization_status: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          ensemble_id: string
          id?: string
          idempotency_key: string
          import_fingerprint: string
          measure_map_id?: string | null
          mode: string
          name: string
          piece_id: string
          synchronization_status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          ensemble_id?: string
          id?: string
          idempotency_key?: string
          import_fingerprint?: string
          measure_map_id?: string | null
          mode?: string
          name?: string
          piece_id?: string
          synchronization_status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "playback_sets_ensemble_piece_fkey"
            columns: ["ensemble_id", "piece_id"]
            isOneToOne: false
            referencedRelation: "ensemble_pieces"
            referencedColumns: ["ensemble_id", "piece_id"]
          },
          {
            foreignKeyName: "playback_sets_measure_map_fkey"
            columns: ["piece_id", "measure_map_id"]
            isOneToOne: false
            referencedRelation: "measure_time_maps"
            referencedColumns: ["piece_id", "id"]
          },
          {
            foreignKeyName: "playback_sets_piece_fkey"
            columns: ["piece_id"]
            isOneToOne: false
            referencedRelation: "pieces"
            referencedColumns: ["id"]
          },
        ]
      }
      playback_tracks: {
        Row: {
          created_at: string
          duration_seconds: number
          ensemble_id: string
          id: string
          original_filename: string
          piece_file_id: string
          piece_id: string
          playback_set_id: string
          position: number
          role: string
          voice_group_id: string | null
        }
        Insert: {
          created_at?: string
          duration_seconds: number
          ensemble_id: string
          id?: string
          original_filename: string
          piece_file_id: string
          piece_id: string
          playback_set_id: string
          position?: number
          role: string
          voice_group_id?: string | null
        }
        Update: {
          created_at?: string
          duration_seconds?: number
          ensemble_id?: string
          id?: string
          original_filename?: string
          piece_file_id?: string
          piece_id?: string
          playback_set_id?: string
          position?: number
          role?: string
          voice_group_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "playback_tracks_organization_set_fkey"
            columns: ["piece_id", "ensemble_id", "playback_set_id"]
            isOneToOne: false
            referencedRelation: "playback_sets"
            referencedColumns: ["piece_id", "ensemble_id", "id"]
          },
          {
            foreignKeyName: "playback_tracks_piece_file_fkey"
            columns: ["piece_id", "piece_file_id"]
            isOneToOne: false
            referencedRelation: "piece_files"
            referencedColumns: ["piece_id", "id"]
          },
          {
            foreignKeyName: "playback_tracks_voice_group_fkey"
            columns: ["ensemble_id", "voice_group_id"]
            isOneToOne: false
            referencedRelation: "voice_groups"
            referencedColumns: ["ensemble_id", "id"]
          },
        ]
      }
      practice_assignment_completions: {
        Row: {
          completed_at: string
          resource_id: string
          user_id: string
        }
        Insert: {
          completed_at: string
          resource_id: string
          user_id: string
        }
        Update: {
          completed_at?: string
          resource_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "practice_assignment_completions_resource_id_fkey"
            columns: ["resource_id"]
            isOneToOne: false
            referencedRelation: "practice_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_assignment_completions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "organization_memberships"
            referencedColumns: ["user_id"]
          },
        ]
      }
      practice_assignment_retention_policy: {
        Row: {
          completed_visible_days: number
          delete_after_days: number | null
          ensemble_id: string
          guided_practice_days: number
          member_visible_days: number
        }
        Insert: {
          completed_visible_days?: number
          delete_after_days?: number | null
          ensemble_id: string
          guided_practice_days?: number
          member_visible_days?: number
        }
        Update: {
          completed_visible_days?: number
          delete_after_days?: number | null
          ensemble_id?: string
          guided_practice_days?: number
          member_visible_days?: number
        }
        Relationships: [
          {
            foreignKeyName: "practice_assignment_retention_policy_ensemble_fkey"
            columns: ["ensemble_id"]
            isOneToOne: true
            referencedRelation: "ensembles"
            referencedColumns: ["id"]
          },
        ]
      }
      practice_assignment_voice_groups: {
        Row: {
          created_at: string
          ensemble_id: string
          practice_assignment_id: string
          voice_group_id: string
        }
        Insert: {
          created_at?: string
          ensemble_id: string
          practice_assignment_id: string
          voice_group_id: string
        }
        Update: {
          created_at?: string
          ensemble_id?: string
          practice_assignment_id?: string
          voice_group_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "practice_assignment_voice_groups_assignment_fkey"
            columns: ["practice_assignment_id"]
            isOneToOne: false
            referencedRelation: "practice_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_assignment_voice_groups_ensemble_assignment_fkey"
            columns: ["ensemble_id", "practice_assignment_id"]
            isOneToOne: false
            referencedRelation: "practice_assignments"
            referencedColumns: ["ensemble_id", "id"]
          },
          {
            foreignKeyName: "practice_assignment_voice_groups_ensemble_voice_group_fkey"
            columns: ["ensemble_id", "voice_group_id"]
            isOneToOne: false
            referencedRelation: "voice_groups"
            referencedColumns: ["ensemble_id", "id"]
          },
          {
            foreignKeyName: "practice_assignment_voice_groups_voice_group_fkey"
            columns: ["voice_group_id"]
            isOneToOne: false
            referencedRelation: "voice_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      practice_assignments: {
        Row: {
          audience_scope: string
          created_at: string | null
          description: string | null
          due_at: string | null
          ensemble_id: string
          id: string
          is_active: boolean | null
          piece_id: string | null
          practice_section_id: string | null
          rehearsal_id: string | null
          sort_order: number | null
          source_rehearsal_id: string | null
          title: string
          updated_at: string | null
        }
        Insert: {
          audience_scope?: string
          created_at?: string | null
          description?: string | null
          due_at?: string | null
          ensemble_id: string
          id?: string
          is_active?: boolean | null
          piece_id?: string | null
          practice_section_id?: string | null
          rehearsal_id?: string | null
          sort_order?: number | null
          source_rehearsal_id?: string | null
          title: string
          updated_at?: string | null
        }
        Update: {
          audience_scope?: string
          created_at?: string | null
          description?: string | null
          due_at?: string | null
          ensemble_id?: string
          id?: string
          is_active?: boolean | null
          piece_id?: string | null
          practice_section_id?: string | null
          rehearsal_id?: string | null
          sort_order?: number | null
          source_rehearsal_id?: string | null
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "practice_assignments_organization_ensemble_fkey"
            columns: ["ensemble_id"]
            isOneToOne: false
            referencedRelation: "ensembles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_assignments_organization_ensemble_piece_fkey"
            columns: ["ensemble_id", "piece_id"]
            isOneToOne: false
            referencedRelation: "ensemble_pieces"
            referencedColumns: ["ensemble_id", "piece_id"]
          },
          {
            foreignKeyName: "practice_assignments_organization_ensemble_rehearsal_fkey"
            columns: ["ensemble_id", "rehearsal_id"]
            isOneToOne: false
            referencedRelation: "rehearsals"
            referencedColumns: ["ensemble_id", "id"]
          },
          {
            foreignKeyName: "practice_assignments_organization_ensemble_source_rehearsal_fke"
            columns: ["ensemble_id", "source_rehearsal_id"]
            isOneToOne: false
            referencedRelation: "rehearsals"
            referencedColumns: ["ensemble_id", "id"]
          },
          {
            foreignKeyName: "practice_assignments_organization_piece_fkey"
            columns: ["piece_id"]
            isOneToOne: false
            referencedRelation: "pieces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_assignments_organization_piece_section_fkey"
            columns: ["piece_id", "practice_section_id"]
            isOneToOne: false
            referencedRelation: "practice_sections"
            referencedColumns: ["piece_id", "id"]
          },
          {
            foreignKeyName: "practice_assignments_organization_rehearsal_fkey"
            columns: ["rehearsal_id"]
            isOneToOne: false
            referencedRelation: "rehearsals"
            referencedColumns: ["id"]
          },
        ]
      }
      practice_sections: {
        Row: {
          audio_end_seconds: number | null
          audio_file_id: string | null
          audio_start_seconds: number | null
          created_at: string | null
          created_for_assignment_id: string | null
          default_tempo_percent: number | null
          description: string | null
          end_measure: number | null
          id: string
          is_active: boolean | null
          is_standalone: boolean
          musicxml_default_tempo_bpm: number
          musicxml_file_id: string | null
          musicxml_renderer: string
          piece_id: string | null
          playback_set_id: string | null
          sort_order: number | null
          source_ensemble_id: string | null
          source_rehearsal_id: string | null
          start_measure: number | null
          title: string
          updated_at: string | null
        }
        Insert: {
          audio_end_seconds?: number | null
          audio_file_id?: string | null
          audio_start_seconds?: number | null
          created_at?: string | null
          created_for_assignment_id?: string | null
          default_tempo_percent?: number | null
          description?: string | null
          end_measure?: number | null
          id?: string
          is_active?: boolean | null
          is_standalone?: boolean
          musicxml_default_tempo_bpm?: number
          musicxml_file_id?: string | null
          musicxml_renderer?: string
          piece_id?: string | null
          playback_set_id?: string | null
          sort_order?: number | null
          source_ensemble_id?: string | null
          source_rehearsal_id?: string | null
          start_measure?: number | null
          title: string
          updated_at?: string | null
        }
        Update: {
          audio_end_seconds?: number | null
          audio_file_id?: string | null
          audio_start_seconds?: number | null
          created_at?: string | null
          created_for_assignment_id?: string | null
          default_tempo_percent?: number | null
          description?: string | null
          end_measure?: number | null
          id?: string
          is_active?: boolean | null
          is_standalone?: boolean
          musicxml_default_tempo_bpm?: number
          musicxml_file_id?: string | null
          musicxml_renderer?: string
          piece_id?: string | null
          playback_set_id?: string | null
          sort_order?: number | null
          source_ensemble_id?: string | null
          source_rehearsal_id?: string | null
          start_measure?: number | null
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "practice_sections_assignment_owner_fkey"
            columns: ["created_for_assignment_id"]
            isOneToOne: false
            referencedRelation: "practice_assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_sections_organization_piece_audio_file_fkey"
            columns: ["piece_id", "audio_file_id"]
            isOneToOne: false
            referencedRelation: "piece_files"
            referencedColumns: ["piece_id", "id"]
          },
          {
            foreignKeyName: "practice_sections_organization_piece_fkey"
            columns: ["piece_id"]
            isOneToOne: false
            referencedRelation: "pieces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "practice_sections_organization_piece_musicxml_file_fkey"
            columns: ["piece_id", "musicxml_file_id"]
            isOneToOne: false
            referencedRelation: "piece_files"
            referencedColumns: ["piece_id", "id"]
          },
          {
            foreignKeyName: "practice_sections_organization_source_rehearsal_fkey"
            columns: ["source_ensemble_id", "source_rehearsal_id"]
            isOneToOne: false
            referencedRelation: "rehearsals"
            referencedColumns: ["ensemble_id", "id"]
          },
          {
            foreignKeyName: "practice_sections_playback_set_fkey"
            columns: ["piece_id", "playback_set_id"]
            isOneToOne: false
            referencedRelation: "playback_sets"
            referencedColumns: ["piece_id", "id"]
          },
        ]
      }
      profiles: {
        Row: {
          account_setup_status: string
          approved_at: string | null
          approved_by: string | null
          created_at: string | null
          deactivated_at: string | null
          deactivated_by: string | null
          deactivation_reason: string | null
          display_name: string | null
          email_normalized: string | null
          guest_access_expires_at: string | null
          guest_can_view_sheet_music: boolean
          id: string
          membership_id: string
          onboarding_method: string
          reject_reason: string | null
          rejected_at: string | null
          rejected_by: string | null
          role: string
          status: string
          updated_at: string | null
        }
        Insert: {
          account_setup_status?: string
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string | null
          deactivated_at?: string | null
          deactivated_by?: string | null
          deactivation_reason?: string | null
          display_name?: string | null
          email_normalized?: string | null
          guest_access_expires_at?: string | null
          guest_can_view_sheet_music?: boolean
          id: string
          membership_id?: string
          onboarding_method?: string
          reject_reason?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          role?: string
          status?: string
          updated_at?: string | null
        }
        Update: {
          account_setup_status?: string
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string | null
          deactivated_at?: string | null
          deactivated_by?: string | null
          deactivation_reason?: string | null
          display_name?: string | null
          email_normalized?: string | null
          guest_access_expires_at?: string | null
          guest_can_view_sheet_music?: boolean
          id?: string
          membership_id?: string
          onboarding_method?: string
          reject_reason?: string | null
          rejected_at?: string | null
          rejected_by?: string | null
          role?: string
          status?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      project_ensembles: {
        Row: {
          created_at: string
          ensemble_id: string
          id: string
          project_id: string
        }
        Insert: {
          created_at?: string
          ensemble_id: string
          id?: string
          project_id: string
        }
        Update: {
          created_at?: string
          ensemble_id?: string
          id?: string
          project_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_ensembles_organization_ensemble_fkey"
            columns: ["ensemble_id"]
            isOneToOne: false
            referencedRelation: "ensembles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_ensembles_organization_project_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      project_pieces: {
        Row: {
          piece_id: string
          project_id: string
          sort_order: number | null
        }
        Insert: {
          piece_id: string
          project_id: string
          sort_order?: number | null
        }
        Update: {
          piece_id?: string
          project_id?: string
          sort_order?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "project_pieces_organization_piece_fkey"
            columns: ["piece_id"]
            isOneToOne: false
            referencedRelation: "pieces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_pieces_organization_project_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          created_at: string | null
          description: string | null
          id: string
          is_published: boolean
          location: string | null
          slug: string
          starts_at: string | null
          title: string
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          id?: string
          is_published?: boolean
          location?: string | null
          slug: string
          starts_at?: string | null
          title: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          id?: string
          is_published?: boolean
          location?: string | null
          slug?: string
          starts_at?: string | null
          title?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      recordings: {
        Row: {
          created_at: string | null
          description: string | null
          external_url: string | null
          id: string
          is_published: boolean
          piece_id: string | null
          project_id: string | null
          recording_date: string | null
          recording_type: string
          sort_order: number | null
          storage_path: string | null
          title: string
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          description?: string | null
          external_url?: string | null
          id?: string
          is_published?: boolean
          piece_id?: string | null
          project_id?: string | null
          recording_date?: string | null
          recording_type?: string
          sort_order?: number | null
          storage_path?: string | null
          title: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          description?: string | null
          external_url?: string | null
          id?: string
          is_published?: boolean
          piece_id?: string | null
          project_id?: string | null
          recording_date?: string | null
          recording_type?: string
          sort_order?: number | null
          storage_path?: string | null
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "recordings_organization_piece_fkey"
            columns: ["piece_id"]
            isOneToOne: false
            referencedRelation: "pieces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recordings_organization_project_fkey"
            columns: ["project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id"]
          },
        ]
      }
      rehearsal_attendance: {
        Row: {
          anonymized_at: string | null
          attended: boolean
          created_at: string | null
          id: string
          membership_id: string | null
          note: string | null
          rehearsal_id: string | null
          updated_at: string | null
          user_id: string | null
          voice_group_label_snapshot: string | null
        }
        Insert: {
          anonymized_at?: string | null
          attended?: boolean
          created_at?: string | null
          id?: string
          membership_id?: string | null
          note?: string | null
          rehearsal_id?: string | null
          updated_at?: string | null
          user_id?: string | null
          voice_group_label_snapshot?: string | null
        }
        Update: {
          anonymized_at?: string | null
          attended?: boolean
          created_at?: string | null
          id?: string
          membership_id?: string | null
          note?: string | null
          rehearsal_id?: string | null
          updated_at?: string | null
          user_id?: string | null
          voice_group_label_snapshot?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rehearsal_attendance_organization_membership_fkey"
            columns: ["membership_id"]
            isOneToOne: false
            referencedRelation: "organization_memberships"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rehearsal_attendance_organization_rehearsal_fkey"
            columns: ["rehearsal_id"]
            isOneToOne: false
            referencedRelation: "rehearsals"
            referencedColumns: ["id"]
          },
        ]
      }
      rehearsal_pieces: {
        Row: {
          actually_rehearsed: boolean | null
          id: string
          note: string | null
          piece_id: string | null
          planned: boolean | null
          rehearsal_id: string | null
          sort_order: number | null
          worked_on_note: string | null
        }
        Insert: {
          actually_rehearsed?: boolean | null
          id?: string
          note?: string | null
          piece_id?: string | null
          planned?: boolean | null
          rehearsal_id?: string | null
          sort_order?: number | null
          worked_on_note?: string | null
        }
        Update: {
          actually_rehearsed?: boolean | null
          id?: string
          note?: string | null
          piece_id?: string | null
          planned?: boolean | null
          rehearsal_id?: string | null
          sort_order?: number | null
          worked_on_note?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rehearsal_pieces_organization_piece_fkey"
            columns: ["piece_id"]
            isOneToOne: false
            referencedRelation: "pieces"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rehearsal_pieces_organization_rehearsal_fkey"
            columns: ["rehearsal_id"]
            isOneToOne: false
            referencedRelation: "rehearsals"
            referencedColumns: ["id"]
          },
        ]
      }
      rehearsal_practice_sections: {
        Row: {
          created_at: string | null
          ensemble_id: string
          id: string
          practice_section_id: string | null
          rehearsal_id: string | null
          sort_order: number | null
          target_voice_group_id: string | null
        }
        Insert: {
          created_at?: string | null
          ensemble_id: string
          id?: string
          practice_section_id?: string | null
          rehearsal_id?: string | null
          sort_order?: number | null
          target_voice_group_id?: string | null
        }
        Update: {
          created_at?: string | null
          ensemble_id?: string
          id?: string
          practice_section_id?: string | null
          rehearsal_id?: string | null
          sort_order?: number | null
          target_voice_group_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rehearsal_practice_sections_exact_rehearsal_fkey"
            columns: ["ensemble_id", "rehearsal_id"]
            isOneToOne: false
            referencedRelation: "rehearsals"
            referencedColumns: ["ensemble_id", "id"]
          },
          {
            foreignKeyName: "rehearsal_practice_sections_organization_ensemble_fkey"
            columns: ["ensemble_id"]
            isOneToOne: false
            referencedRelation: "ensembles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rehearsal_practice_sections_organization_rehearsal_fkey"
            columns: ["rehearsal_id"]
            isOneToOne: false
            referencedRelation: "rehearsals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rehearsal_practice_sections_organization_section_fkey"
            columns: ["practice_section_id"]
            isOneToOne: false
            referencedRelation: "practice_sections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rehearsal_practice_sections_target_voice_group_fkey"
            columns: ["ensemble_id", "target_voice_group_id"]
            isOneToOne: false
            referencedRelation: "voice_groups"
            referencedColumns: ["ensemble_id", "id"]
          },
        ]
      }
      rehearsal_private_notes: {
        Row: {
          ensemble_id: string
          notes: string
          rehearsal_id: string
        }
        Insert: {
          ensemble_id: string
          notes?: string
          rehearsal_id: string
        }
        Update: {
          ensemble_id?: string
          notes?: string
          rehearsal_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rehearsal_private_notes_rehearsal_fkey"
            columns: ["ensemble_id", "rehearsal_id"]
            isOneToOne: true
            referencedRelation: "rehearsals"
            referencedColumns: ["ensemble_id", "id"]
          },
        ]
      }
      rehearsal_voice_groups: {
        Row: {
          created_at: string
          ensemble_id: string
          rehearsal_id: string
          voice_group_id: string
        }
        Insert: {
          created_at?: string
          ensemble_id: string
          rehearsal_id: string
          voice_group_id: string
        }
        Update: {
          created_at?: string
          ensemble_id?: string
          rehearsal_id?: string
          voice_group_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "rehearsal_voice_groups_organization_ensemble_rehearsal_fkey"
            columns: ["ensemble_id", "rehearsal_id"]
            isOneToOne: false
            referencedRelation: "rehearsals"
            referencedColumns: ["ensemble_id", "id"]
          },
          {
            foreignKeyName: "rehearsal_voice_groups_organization_ensemble_voice_group_fkey"
            columns: ["ensemble_id", "voice_group_id"]
            isOneToOne: false
            referencedRelation: "voice_groups"
            referencedColumns: ["ensemble_id", "id"]
          },
          {
            foreignKeyName: "rehearsal_voice_groups_rehearsal_fkey"
            columns: ["rehearsal_id"]
            isOneToOne: false
            referencedRelation: "rehearsals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rehearsal_voice_groups_voice_group_fkey"
            columns: ["voice_group_id"]
            isOneToOne: false
            referencedRelation: "voice_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      rehearsals: {
        Row: {
          archive_summary: string | null
          archive_updated_at: string | null
          archived_at: string | null
          audience_scope: string
          correction_notes: string | null
          created_at: string | null
          description: string | null
          ends_at: string | null
          ensemble_id: string
          homework_notes: string | null
          id: string
          is_cancelled: boolean
          location: string | null
          member_hidden_at: string | null
          planned_notes: string | null
          starts_at: string
          type: string
          updated_at: string
          worked_on_notes: string | null
        }
        Insert: {
          archive_summary?: string | null
          archive_updated_at?: string | null
          archived_at?: string | null
          audience_scope?: string
          correction_notes?: string | null
          created_at?: string | null
          description?: string | null
          ends_at?: string | null
          ensemble_id: string
          homework_notes?: string | null
          id?: string
          is_cancelled?: boolean
          location?: string | null
          member_hidden_at?: string | null
          planned_notes?: string | null
          starts_at: string
          type?: string
          updated_at?: string
          worked_on_notes?: string | null
        }
        Update: {
          archive_summary?: string | null
          archive_updated_at?: string | null
          archived_at?: string | null
          audience_scope?: string
          correction_notes?: string | null
          created_at?: string | null
          description?: string | null
          ends_at?: string | null
          ensemble_id?: string
          homework_notes?: string | null
          id?: string
          is_cancelled?: boolean
          location?: string | null
          member_hidden_at?: string | null
          planned_notes?: string | null
          starts_at?: string
          type?: string
          updated_at?: string
          worked_on_notes?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rehearsals_organization_ensemble_fkey"
            columns: ["ensemble_id"]
            isOneToOne: false
            referencedRelation: "ensembles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_activity_summary: {
        Row: {
          last_activity_label: string | null
          last_activity_type: string | null
          last_learning_resource_at: string | null
          last_meaningful_at: string | null
          last_planning_at: string | null
          last_practice_at: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          last_activity_label?: string | null
          last_activity_type?: string | null
          last_learning_resource_at?: string | null
          last_meaningful_at?: string | null
          last_planning_at?: string | null
          last_practice_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          last_activity_label?: string | null
          last_activity_type?: string | null
          last_learning_resource_at?: string | null
          last_meaningful_at?: string | null
          last_planning_at?: string | null
          last_practice_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_piece_activity: {
        Row: {
          created_at: string | null
          first_opened_at: string | null
          last_opened_at: string | null
          opened_count: number | null
          piece_id: string
          updated_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string | null
          first_opened_at?: string | null
          last_opened_at?: string | null
          opened_count?: number | null
          piece_id: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          first_opened_at?: string | null
          last_opened_at?: string | null
          opened_count?: number | null
          piece_id?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_piece_activity_organization_piece_fkey"
            columns: ["piece_id"]
            isOneToOne: false
            referencedRelation: "pieces"
            referencedColumns: ["id"]
          },
        ]
      }
      user_resource_activity: {
        Row: {
          activity_type: string
          completed_at: string | null
          created_at: string
          first_seen_at: string
          id: string
          last_seen_at: string
          resource_id: string
          resource_type: string
          seen_count: number
          updated_at: string
          user_id: string
        }
        Insert: {
          activity_type: string
          completed_at?: string | null
          created_at?: string
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          resource_id: string
          resource_type: string
          seen_count?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          activity_type?: string
          completed_at?: string | null
          created_at?: string
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          resource_id?: string
          resource_type?: string
          seen_count?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      voice_groups: {
        Row: {
          created_at: string
          ensemble_id: string
          id: string
          is_active: boolean
          name: string
          short_name: string | null
          sort_order: number
          updated_at: string
        }
        Insert: {
          created_at?: string
          ensemble_id: string
          id?: string
          is_active?: boolean
          name: string
          short_name?: string | null
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          ensemble_id?: string
          id?: string
          is_active?: boolean
          name?: string
          short_name?: string | null
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "voice_groups_organization_ensemble_fkey"
            columns: ["ensemble_id"]
            isOneToOne: false
            referencedRelation: "ensembles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_member_invitation: {
        Args: { target_invitation_id: string }
        Returns: {
          invitation_id: string
          onboarding_method: string
          requires_password_setup: boolean
        }[]
      }
      add_member_initial_ensemble: {
        Args: {
          target_ensemble_id: string
          target_membership_id: string
          target_voice_group_id?: string
        }
        Returns: undefined
      }
      apply_ensemble_onboarding_membership_state: {
        Args: {
          target_account_setup_status?: string
          target_auth_user_id: string
          target_display_name?: string
          target_invitation_id: string
          target_transition: string
        }
        Returns: {
          membership_account_setup_status: string
          membership_id: string
          membership_status: string
        }[]
      }
      approve_member_with_ensemble_assignments: {
        Args: {
          target_display_name?: string
          target_ensemble_assignments: Json
          target_guest_access_expires_at?: string
          target_guest_can_view_sheet_music?: boolean
          target_membership_id: string
          target_role: string
        }
        Returns: undefined
      }
      archive_ensemble: {
        Args: { target_ensemble_id: string }
        Returns: {
          ensemble_id: string
          ensemble_status: string
        }[]
      }
      archive_ensemble_piece: {
        Args: { target_ensemble_id: string; target_piece_id: string }
        Returns: undefined
      }
      assign_organization_membership_to_ensemble: {
        Args: {
          target_ensemble_id: string
          target_organization_membership_id: string
          target_voice_group_id?: string
        }
        Returns: string
      }
      associate_piece_with_ensemble: {
        Args: { target_ensemble_id: string; target_piece_id: string }
        Returns: string
      }
      authorize_private_storage_read: {
        Args: {
          target_bucket_id: string
          target_object_name: string
          target_resource_id: string
          target_resource_kind: string
        }
        Returns: boolean
      }
      begin_storage_object_cleanup: {
        Args: { target_bucket_id: string; target_object_name: string }
        Returns: Json
      }
      begin_storage_object_upload_cleanup: {
        Args: {
          target_bucket_id: string
          target_object_name: string
          target_reservation_token: string
        }
        Returns: boolean
      }
      cancel_member_invitation: {
        Args: { target_failed_record?: boolean; target_invitation_id: string }
        Returns: undefined
      }
      claim_auth_identity_deletion_batch: {
        Args: { batch_limit?: number }
        Returns: {
          claimed_attempt_count: number
          claimed_claim_token: string
          claimed_user_id: string
        }[]
      }
      complete_account_setup_state: {
        Args: { target_display_name: string; target_membership_id: string }
        Returns: boolean
      }
      complete_practice_assignment: {
        Args: { target_assignment_id: string; target_ensemble_id: string }
        Returns: undefined
      }
      complete_recovered_account_setup_state: { Args: never; Returns: number }
      create_ensemble: {
        Args: {
          target_ensemble_id: string
          target_name: string
          target_short_name?: string
        }
        Returns: {
          ensemble_id: string
          ensemble_name: string
          ensemble_short_name: string
          ensemble_sort_order: number
          ensemble_status: string
        }[]
      }
      create_ensemble_aware_organization_invitation: {
        Args: {
          target_display_name: string
          target_email_normalized: string
          target_ensemble_assignments: Json
          target_expires_at: string
          target_guest_access_expires_at: string
          target_guest_can_view_sheet_music: boolean
          target_invitation_id: string
          target_onboarding_method: string
          target_role: string
        }
        Returns: {
          accepted_at: string | null
          auth_user_id: string | null
          cancelled_at: string | null
          created_at: string
          delivery_error: string | null
          delivery_kind: string | null
          delivery_status: string
          display_name: string | null
          email_normalized: string
          expires_at: string | null
          guest_access_expires_at: string | null
          guest_can_view_sheet_music: boolean
          id: string
          intended_role: string
          intended_status: string
          invited_at: string
          invited_by: string | null
          last_sent_at: string | null
          onboarding_method: string
          pii_redacted_at: string | null
          requires_password_setup: boolean
          retry_count: number
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "choir_invitations"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      create_ensemble_voice_group: {
        Args: {
          target_ensemble_id: string
          target_name: string
          target_short_name?: string
        }
        Returns: string
      }
      create_piece_with_ensembles: {
        Args: {
          target_arranger: string
          target_category: string
          target_composer: string
          target_ensemble_ids: string[]
          target_is_visible: boolean
          target_practice_note: string
          target_project_ids: string[]
          target_slug: string
          target_status: string
          target_title: string
        }
        Returns: string
      }
      create_rehearsal_batch_with_audience: {
        Args: {
          target_audience_scope: string
          target_ends_at: string[]
          target_ensemble_id: string
          target_location: string
          target_planned_notes: string
          target_starts_at: string[]
          target_type: string
          target_voice_group_ids: string[]
        }
        Returns: string[]
      }
      current_account_deletion_state: {
        Args: never
        Returns: {
          deletion_pending: boolean
          requested_at: string | null
          status: string | null
        }[]
      }
      current_user_has_password: { Args: never; Returns: boolean }
      delete_calendar_retention_items: {
        Args: never
        Returns: {
          deleted_calendar_events: number
          deleted_rehearsals: number
        }[]
      }
      delete_ensemble_voice_group: {
        Args: { target_ensemble_id: string; target_voice_group_id: string }
        Returns: undefined
      }
      enqueue_orphaned_auth_identity: {
        Args: { target_user_id: string }
        Returns: boolean
      }
      ensure_ensemble_onboarding_membership: {
        Args: {
          target_allow_existing?: boolean
          target_auth_user_id: string
          target_display_name: string
          target_email_normalized: string
          target_invitation_id: string
          target_onboarding_method: string
        }
        Returns: {
          already_existed: boolean
          membership_account_setup_status: string
          membership_id: string
          membership_status: string
        }[]
      }
      expire_storage_object_upload: {
        Args: { target_bucket_id: string; target_object_name: string }
        Returns: boolean
      }
      finalize_storage_object_upload: {
        Args: {
          target_bucket_id: string
          target_object_name: string
          target_reservation_token: string
          target_resource_id: string
          target_resource_kind: string
        }
        Returns: boolean
      }
      get_admin_engagement_overview: {
        Args: never
        Returns: {
          active_member_count: number
          active_this_month: number
          active_this_week: number
        }[]
      }
      get_auth_identity_deletion_dry_run_summary: {
        Args: never
        Returns: {
          blocked_rows: number
          dependency_release_gate_green: boolean
          due_rows: number
          eligible_rows: number
          pending_rows: number
          queue_rows: number
          within_attempt_budget_rows: number
        }[]
      }
      get_authorized_piece_file_sizes: {
        Args: { target_piece_file_ids: string[] }
        Returns: {
          piece_file_id: string
          size_bytes: number
        }[]
      }
      get_calendar_subscription_token: {
        Args: { target_membership_id: string }
        Returns: {
          created_at: string
          last_rotated_at: string
          token_ciphertext: string
        }[]
      }
      get_visible_ensemble_voice_group_members: {
        Args: { target_ensemble_id: string; target_voice_group_id: string }
        Returns: {
          display_name: string
          id: string
          voice_group_id: string
          voice_group_name: string
        }[]
      }
      import_bulk_playback_set: {
        Args: {
          target_ensemble_id: string
          target_existing_measure_map_id?: string
          target_idempotency_key: string
          target_measure_map?: Json
          target_mode: string
          target_name: string
          target_piece_id: string
          target_tracks: Json
        }
        Returns: Json
      }
      import_measure_time_maps: {
        Args: {
          target_audio_file_ids: string[]
          target_entries: Json
          target_loop_end_trim_ms?: number
          target_piece_id: string
          target_playback_order_string: string
          target_reference_bpm?: number
        }
        Returns: string[]
      }
      prepare_storage_historical_migration: {
        Args: {
          target_batch_id: string
          target_expected_size_bytes: number
          target_parent_resource_id: string
          target_resource_id: string
          target_resource_kind: string
          target_run_id: string
          target_source_bucket_id: string
          target_source_checksum_sha256: string
          target_source_entry_id: string
          target_source_object_name: string
          target_target_bucket_id: string
          target_target_checksum_sha256: string
          target_target_object_name: string
        }
        Returns: Json
      }
      reactivate_ensemble: {
        Args: { target_ensemble_id: string }
        Returns: {
          ensemble_id: string
          ensemble_status: string
        }[]
      }
      reactivate_member_with_ensemble_assignments: {
        Args: {
          target_ensemble_assignments?: Json
          target_membership_id: string
        }
        Returns: undefined
      }
      read_calendar_subscription_feed: {
        Args: { target_token_hash: string }
        Returns: {
          description: string | null
          ends_at: string | null
          ensemble_name: string | null
          event_id: string | null
          event_kind: string | null
          is_cancelled: boolean | null
          location: string | null
          organization_locale: string | null
          organization_name: string
          organization_timezone: string | null
          rehearsal_type: string | null
          starts_at: string | null
          title: string | null
          updated_at: string | null
        }[]
      }
      record_auth_identity_deletion_result: {
        Args: {
          target_claim_token: string
          target_outcome: string
          target_reason_code?: string
          target_user_id: string
        }
        Returns: boolean
      }
      record_meaningful_activity: {
        Args: {
          target_activity_type: string
          target_resource_id?: string
          target_resource_type?: string
        }
        Returns: undefined
      }
      release_storage_object_upload: {
        Args: {
          target_bucket_id: string
          target_object_name: string
          target_reservation_token: string
        }
        Returns: boolean
      }
      remove_organization_member: {
        Args: { target_membership_id: string }
        Returns: undefined
      }
      remove_organization_membership_from_ensemble: {
        Args: {
          target_ensemble_id: string
          target_organization_membership_id: string
        }
        Returns: undefined
      }
      reorder_ensemble_pieces: {
        Args: { ordered_piece_ids: string[]; target_ensemble_id: string }
        Returns: undefined
      }
      reorder_ensemble_voice_groups: {
        Args: { ordered_ids: string[]; target_ensemble_id: string }
        Returns: undefined
      }
      reorder_ensembles: {
        Args: { target_ensemble_ids: string[]; target_status: string }
        Returns: {
          ensemble_id: string
          ensemble_sort_order: number
        }[]
      }
      reorder_learning_resources: {
        Args: { ordered_ids: string[]; target_category: string }
        Returns: undefined
      }
      reorder_piece_files: {
        Args: {
          ordered_ids: string[]
          target_file_type: string
          target_piece_id: string
        }
        Returns: undefined
      }
      reorder_piece_reference_recordings: {
        Args: { ordered_ids: string[]; target_piece_id: string }
        Returns: undefined
      }
      replace_concert_program: {
        Args: { target_concert_id: string; target_items: Json }
        Returns: undefined
      }
      request_account_deletion: {
        Args: never
        Returns: {
          blocking_reason: string | null
          outcome: string
        }[]
      }
      reserve_concert_recording_storage_upload: {
        Args: {
          target_object_name: string
          target_project_id: string
          target_recording_id: string
          target_reserved_size_bytes: number
        }
        Returns: string
      }
      reserve_learning_resource_storage_upload: {
        Args: {
          target_learning_resource_id: string
          target_object_name: string
          target_reserved_size_bytes: number
          target_resource_kind: string
        }
        Returns: string
      }
      reserve_storage_object_upload: {
        Args: {
          target_bucket_id: string
          target_object_name: string
          target_reserved_size_bytes: number
          target_resource_kind: string
        }
        Returns: string
      }
      retire_storage_object_binding: {
        Args: {
          target_bucket_id: string
          target_cleanup_generation: number
          target_cleanup_token: string
          target_object_name: string
        }
        Returns: boolean
      }
      revalidate_auth_identity_deletion_claim: {
        Args: { target_claim_token: string; target_user_id: string }
        Returns: string
      }
      revoke_calendar_subscription_token: {
        Args: { target_membership_id: string }
        Returns: boolean
      }
      rollback_bulk_playback_set: {
        Args: { target_playback_set_id: string }
        Returns: boolean
      }
      rollback_storage_historical_migration: {
        Args: {
          target_source_checksum_sha256: string
          target_source_entry_id: string
        }
        Returns: Json
      }
      run_calendar_retention_cleanup: {
        Args: never
        Returns: {
          archived_calendar_events: number
          archived_rehearsals: number
          hidden_calendar_events: number
          hidden_rehearsals: number
        }[]
      }
      save_calendar_retention_policy: {
        Args: {
          target_admin_delete_before: string | null
          target_archive_before: string
          target_member_hide_before: string
        }
        Returns: {
          admin_delete_before: string
          archive_before: string
          member_hide_before: string
        }[]
      }
      save_calendar_subscription_token: {
        Args: {
          new_token_ciphertext: string
          new_token_hash: string
          target_membership_id: string
          target_user_id: string
        }
        Returns: {
          created_at: string
          last_rotated_at: string
        }[]
      }
      save_musicxml_part_mappings: {
        Args: {
          target_mappings: Json
          target_piece_file_id: string
          target_source_revision: string
        }
        Returns: undefined
      }
      save_practice_assignment_with_audience: {
        Args: {
          target_audience_scope: string
          target_description: string
          target_due_at: string
          target_ensemble_id: string
          target_id: string
          target_is_active: boolean
          target_piece_id: string
          target_rehearsal_id: string
          target_title: string
          target_voice_group_ids: string[]
        }
        Returns: string
      }
      save_practice_assignment_with_loop: {
        Args: {
          target_audience_scope: string
          target_description: string
          target_due_at: string
          target_ensemble_id: string
          target_id: string
          target_is_active: boolean
          target_piece_id: string
          target_practice_section_id: string
          target_rehearsal_id: string
          target_title: string
          target_voice_group_ids: string[]
        }
        Returns: string
      }
      save_practice_task: {
        Args: { target_ensemble_id: string; target_task: Json }
        Returns: string
      }
      save_rehearsal_with_audience: {
        Args: {
          target_audience_scope: string
          target_ends_at: string
          target_ensemble_id: string
          target_id: string
          target_is_cancelled: boolean
          target_location: string
          target_planned_notes: string
          target_starts_at: string
          target_type: string
          target_voice_group_ids: string[]
        }
        Returns: string
      }
      save_rehearsal_wrap_up: {
        Args: {
          target_archive_summary: string
          target_assignments: Json
          target_ensemble_id: string
          target_piece_ids: string[]
          target_rehearsal_id: string
          target_sections: Json
        }
        Returns: Json
      }
      save_rehearsal_wrap_up_details: {
        Args: {
          target_archive_summary: string
          target_assignments: Json
          target_attendance: Json
          target_ensemble_id: string
          target_notes: Json
          target_piece_ids: string[]
          target_rehearsal_id: string
          target_sections: Json
        }
        Returns: Json
      }
      set_ensemble_membership_voice_group: {
        Args: {
          target_ensemble_id: string
          target_organization_membership_id: string
          target_voice_group_id?: string
        }
        Returns: undefined
      }
      set_ensemble_piece_file_audience: {
        Args: {
          target_audience_scope: string
          target_ensemble_id: string
          target_piece_file_id: string
          target_piece_id: string
          target_voice_group_ids: string[]
        }
        Returns: string
      }
      set_ensemble_practice_section_audiences: {
        Args: {
          target_audiences: Json
          target_piece_id: string
          target_practice_section_id: string
        }
        Returns: undefined
      }
      set_ensemble_voice_group_active: {
        Args: {
          target_ensemble_id: string
          target_is_active: boolean
          target_voice_group_id: string
        }
        Returns: undefined
      }
      set_member_role: {
        Args: {
          target_guest_access_expires_at?: string
          target_guest_can_view_sheet_music?: boolean
          target_membership_id: string
          target_role: string
        }
        Returns: undefined
      }
      set_project_ensembles: {
        Args: { target_ensemble_ids: string[]; target_project_id: string }
        Returns: undefined
      }
      start_bulk_member_operation: {
        Args: {
          target_actor_membership_id: string
          target_id: string
          target_results: Json
          target_rows: Json
        }
        Returns: undefined
      }
      storage_janitor_complete_candidate: {
        Args: {
          target_bucket_id: string
          target_bytes_reclaimed: number
          target_cleanup_generation: number
          target_cleanup_token: string
          target_now: string
          target_object_name: string
          target_result: string
          target_storage_object_id: string
        }
        Returns: boolean
      }
      storage_janitor_current_references: { Args: never; Returns: Json }
      storage_janitor_discover_ledger_candidates: {
        Args: {
          target_batch_size: number
          target_cleanup_delay: string
          target_now: string
          target_reservation_grace: string
        }
        Returns: {
          bucket_id: string
          cleanup_generation: number
          cleanup_token: string
          eligible_at: string
          lifecycle_class: string
          object_exists: boolean
          object_name: string
          object_size_bytes: number
          reason: string
          resource_id: string
          resource_kind: string
          storage_object_created_at: string
          storage_object_id: string
          storage_object_updated_at: string
        }[]
      }
      storage_janitor_discover_unbound_candidates: {
        Args: {
          target_batch_size: number
          target_now: string
          target_reobservation_interval: string
          target_unbound_minimum_age: string
        }
        Returns: {
          automatic_delete_enabled: boolean
          bucket_id: string
          first_observed_at: string
          last_observed_at: string
          lifecycle_class: string
          manual_gate_eligible: boolean
          object_name: string
          object_size_bytes: number
          observation_count: number
          reason: string
          storage_object_created_at: string
          storage_object_id: string
          storage_object_updated_at: string
        }[]
      }
      storage_janitor_observe_unbound_candidate: {
        Args: {
          target_bucket_id: string
          target_now: string
          target_object_name: string
          target_object_size_bytes: number
          target_reobservation_interval: string
          target_storage_object_created_at: string
          target_storage_object_id: string
          target_storage_object_updated_at: string
        }
        Returns: Json
      }
      storage_janitor_record_delete_failure: {
        Args: {
          target_bucket_id: string
          target_cleanup_generation: number
          target_cleanup_token: string
          target_detail: string
          target_now: string
          target_object_name: string
          target_storage_object_id: string
        }
        Returns: boolean
      }
      storage_janitor_revalidate_candidate: {
        Args: {
          target_bucket_id: string
          target_cleanup_delay: string
          target_cleanup_generation: number
          target_cleanup_token: string
          target_lifecycle_class: string
          target_now: string
          target_object_name: string
          target_reservation_grace: string
          target_storage_object_id: string
          target_storage_object_updated_at: string
        }
        Returns: Json
      }
      transfer_organization_ownership: {
        Args: { target_membership_id: string }
        Returns: undefined
      }
      transition_storage_historical_migration: {
        Args: { target_checksum_sha256: string; target_source_entry_id: string }
        Returns: Json
      }
      update_ensemble_metadata: {
        Args: {
          target_ensemble_id: string
          target_name: string
          target_short_name?: string
        }
        Returns: {
          ensemble_id: string
          ensemble_name: string
          ensemble_short_name: string
          ensemble_sort_order: number
          ensemble_status: string
        }[]
      }
      update_ensemble_voice_group: {
        Args: {
          target_ensemble_id: string
          target_name: string
          target_short_name?: string
          target_voice_group_id: string
        }
        Returns: undefined
      }
      update_member_ensemble_participation: {
        Args: {
          target_ensemble_assignments: Json
          target_guest_access_expires_at?: string
          target_guest_can_view_sheet_music?: boolean
          target_membership_id: string
          target_role: string
        }
        Returns: undefined
      }
      update_member_status: {
        Args: {
          target_membership_id: string
          target_reason?: string
          target_transition: string
        }
        Returns: undefined
      }
      update_organization_admin_governance: {
        Args: { target_admins_can_manage_admins: boolean }
        Returns: boolean
      }
      update_organization_metadata: {
        Args: {
          target_organization_name: string
          target_organization_short_name?: string
        }
        Returns: {
          organization_name: string
          organization_short_name: string | null
        }[]
      }
      update_profile_display_name: {
        Args: { target_display_name: string; target_membership_id: string }
        Returns: {
          display_name: string
        }[]
      }
      verify_storage_historical_migration_read: {
        Args: { target_source_entry_id: string }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
