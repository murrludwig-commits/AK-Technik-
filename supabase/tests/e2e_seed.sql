-- NUR TEST-DATENBANK: legt Owner, Administrator und Mitglied für den Browser-Test an.
do $$
declare u record;
begin
  for u in select * from (values
    ('11111111-1111-4111-8111-111111111111'::uuid, 'e2e-owner@test.invalid', '{"first_name":"Olga","last_name":"Owner"}'::jsonb),
    ('22222222-2222-4222-8222-222222222222'::uuid, 'e2e-admin@test.invalid', '{"first_name":"Adam","last_name":"Admin","class_level":"9","class_label":"9a"}'::jsonb),
    ('33333333-3333-4333-8333-333333333333'::uuid, 'e2e-mitglied@test.invalid', '{"first_name":"Mia","last_name":"Mitglied","class_level":"7","class_label":"7b"}'::jsonb)
  ) as t(id, email, meta) loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
      extensions.crypt('Testpasswort123', extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', u.meta, now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
    values (gen_random_uuid(), u.id, u.id::text, jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true), 'email', now(), now(), now());
  end loop;
  perform set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
  perform public.admin_set_status('22222222-2222-4222-8222-222222222222', 'active');
  perform public.admin_set_role('22222222-2222-4222-8222-222222222222', (select id from public.roles where key='admin'));
  perform public.admin_set_status('33333333-3333-4333-8333-333333333333', 'active');
end $$;
