# frozen_string_literal: true

# Runs the shell of the release workflows against a fake gh, and checks the
# gates around publishing and deploying. Needs ruby (standard library only), bash, jq and
# sha256sum, all present on ubuntu-latest.
#
#   ruby .github/tests/release_workflows_test.rb

require 'digest'
require 'json'
require 'open3'
require 'tmpdir'
require 'yaml'

ROOT = File.expand_path('../..', __dir__)
WORKFLOWS = File.join(ROOT, '.github', 'workflows')
BUILT = 'a' * 40 # the commit the run under test builds
OTHER = 'b' * 40
PACKAGE = "EHPK package of this run\n"
BUILT_DIGEST = "sha256:#{Digest::SHA256.hexdigest(PACKAGE)}"
OLD_DIGEST = "sha256:#{'d' * 64}"

# Answers the gh calls of the draft step from fixture files and records them.
FAKE_GH = <<~'GH'
  #!/usr/bin/env ruby
  require 'json'
  dir = ENV.fetch('FAKE_GH_DIR')
  File.open(File.join(dir, 'calls.jsonl'), 'a') { |f| f.puts(ARGV.to_json) }
  failing = ENV['FAKE_GH_FAIL']
  abort "fake gh: #{failing} failed" if failing && ARGV.join(' ').start_with?(failing)

  case ARGV[0]
  when 'api'
    path = ARGV.find { |a| a.start_with?('repos/') }
    file = case path
           when %r{/releases\?} then 'releases.json'
           when %r{/git/matching-refs/} then 'refs.json'
           when %r{/git/tags/} then 'tag.json'
           else abort "fake gh: unexpected api path #{path}"
           end
    exec('jq', '-r', ARGV.fetch(ARGV.index('--jq') + 1), File.join(dir, file))
  when 'release'
    if ARGV[1] == 'view'
      puts ARGV.include?('url') ? 'https://github.example/draft' : File.read(File.join(dir, 'body.md'))
    elsif (flag = ARGV.index('--notes-file'))
      File.write(File.join(dir, 'new-body.md'), File.read(ARGV.fetch(flag + 1)))
    end
  else
    abort "fake gh: unexpected command #{ARGV[0]}"
  end
GH

Run = Struct.new(:ok, :output, :summary, :calls, :new_body, keyword_init: true) do
  # gh release calls that change something.
  def writes
    calls.select { |c| c[0] == 'release' && c[1] != 'view' }
  end

  def said
    "#{output}\n#{summary}"
  end
end

def workflow(name)
  YAML.load_file(File.join(WORKFLOWS, name))
end

# YAML 1.1 reads the key `on` as true.
def triggers(wf)
  wf['on'] || wf[true]
end

def steps(name, job)
  workflow(name).fetch('jobs').fetch(job).fetch('steps')
end

def script(name, job, step)
  found = steps(name, job).find { |s| s['name'] == step }
  raise "#{name}: job #{job} has no step '#{step}'" unless found

  found.fetch('run')
end

# Runs a script the way GitHub runs a `run:` step on Linux: bash -e.
def bash(body, env, dir)
  path = File.join(dir, 'step.sh')
  File.write(path, body)
  Open3.capture2e(env, 'bash', '-e', path, chdir: dir)
end

def release(draft:, tag: 'v0.5.3', target: OTHER, assets: [])
  { 'tag_name' => tag, 'draft' => draft, 'target_commitish' => target, 'assets' => assets }
end

def ehpk(digest)
  { 'name' => 'ci-companion.ehpk', 'digest' => digest }
end

def target_of(call)
  call.include?('--target') ? call[call.index('--target') + 1] : nil
end

def tag_ref(type, sha, tag: 'v0.5.3')
  { 'ref' => "refs/tags/#{tag}", 'object' => { 'type' => type, 'sha' => sha } }
end

def run_draft(releases: [], refs: [], tag_object: {}, ref: 'refs/heads/main', version: '0.5.3', env: {})
  body = script('release-ehpk.yml', 'draft-release', 'Create or update the draft')
  Dir.mktmpdir do |dir|
    bin = File.join(dir, 'bin')
    Dir.mkdir(bin)
    File.write(File.join(bin, 'gh'), FAKE_GH, perm: 0o755)
    File.write(File.join(dir, 'releases.json'), JSON.generate(releases))
    File.write(File.join(dir, 'refs.json'), JSON.generate(refs))
    File.write(File.join(dir, 'tag.json'), JSON.generate(tag_object))
    File.write(File.join(dir, 'body.md'), "Notes someone wrote.\n")
    File.write(File.join(dir, 'ci-companion.ehpk'), PACKAGE)
    summary = File.join(dir, 'summary.md')
    File.write(summary, '')
    # GH_CONFIG_DIR and the dummy token keep a real gh from ever being useful.
    vars = {
      'PATH' => "#{bin}:#{ENV.fetch('PATH')}", 'FAKE_GH_DIR' => dir,
      'GH_CONFIG_DIR' => dir, 'GH_TOKEN' => 'not-a-token', 'GH_REPO' => 'example/repo',
      'GITHUB_REF' => ref, 'GITHUB_SHA' => BUILT, 'GITHUB_STEP_SUMMARY' => summary,
      'VERSION' => version
    }.merge(env)
    output, status = bash(body, vars, dir)
    log = File.join(dir, 'calls.jsonl')
    new_body = File.join(dir, 'new-body.md')
    Run.new(
      ok: status.success?, output: output, summary: File.read(summary),
      calls: File.exist?(log) ? File.readlines(log).map { |l| JSON.parse(l) } : [],
      new_body: File.exist?(new_body) ? File.read(new_body) : nil
    )
  end
end

$failures = 0

def test(name)
  yield
  puts "ok    #{name}"
rescue StandardError => e
  $failures += 1
  puts "FAIL  #{name}\n      #{e.message.gsub("\n", "\n      ")}"
end

def check(condition, message)
  raise message unless condition
end

def refused(run, pattern)
  check(!run.ok, "expected the step to fail:\n#{run.said}")
  check(run.said.match?(pattern), "expected #{pattern.inspect} in:\n#{run.said}")
  check(run.writes.empty?, "expected no release change, got #{run.writes}")
end

def created(run)
  check(run.ok, "expected success:\n#{run.output}")
  check(run.writes.map { |c| c[1] } == ['create'], "expected one create, got #{run.writes}")
  args = run.writes.first
  check(%w[--draft --prerelease].all? { |f| args.include?(f) }, "not a draft pre-release: #{args}")
  check(target_of(args) == BUILT, "wrong target: #{args}")
  notes = args[args.index('--notes') + 1]
  check(notes.include?(BUILT) && notes.include?(BUILT_DIGEST), "notes lack commit or digest: #{notes}")
end

# The target moved, then the file went up, then the change was added to the notes.
def attached(run, before:)
  check(run.ok, "expected success:\n#{run.output}")
  check(run.writes.map { |c| c[1] } == %w[edit upload edit], "got #{run.writes}")
  check(target_of(run.writes[0]) == BUILT, "wrong target: #{run.writes[0]}")
  check(run.writes[1].include?('--clobber'), "no --clobber: #{run.writes[1]}")
  check(run.summary.include?(before), "summary lacks '#{before}':\n#{run.summary}")
  body = run.new_body.to_s
  check(body.start_with?("Notes someone wrote.\n"), "notes lost:\n#{body}")
  check([BUILT, BUILT_DIGEST].all? { |v| body.include?(v) }, "notes lack the new values:\n#{body}")
end

# --- every workflow ---

Dir.glob(File.join(WORKFLOWS, '*.yml')).sort.each do |file|
  name = File.basename(file)

  test "#{name} has only approved triggers" do
    wf = workflow(name)
    approved = %w[workflow_dispatch schedule]
    # The existing critical journey also runs on PRs. Keep that exception read-only.
    if name == 'critical-recovery.yml'
      approved << 'pull_request'
      check(wf['permissions'] == { 'contents' => 'read', 'packages' => 'read' }, 'critical journey can write')
      check(!wf['jobs'].to_s.include?('secrets.CLOUDFLARE'), 'PRs must never use Cloudflare credentials')
    end
    extra = triggers(wf).keys - approved
    check(extra.empty?, "unexpected triggers: #{extra}")
  end

  test "#{name} passes values into run scripts through env" do
    workflow(name).fetch('jobs').each do |id, job|
      job.fetch('steps').each do |step|
        check(!step['run'].to_s.include?('${{'), "#{id}: '#{step['name']}' interpolates into its script")
      end
    end
  end
end

# --- publish-agent-hub.yml ---

test 'publish-agent-hub: publishing is an explicit main-only dispatch' do
  wf = workflow('publish-agent-hub.yml')
  input = triggers(wf).dig('workflow_dispatch', 'inputs', 'publish')
  check(input.values_at('type', 'default') == ['boolean', false], "got #{input}")
  publish = wf.fetch('jobs').fetch('publish')
  check(publish['needs'] == 'check', 'publish does not wait for image tests')
  check(publish['if'].to_s.include?("github.ref == 'refs/heads/main'"), 'publish accepts a non-main ref')
  check(publish['if'].to_s.include?("github.repository == 'companionintelligence/CI-Even-Realities'"),
        'publish accepts a fork')
  check(publish['permissions'] == { 'contents' => 'read', 'packages' => 'write' },
        "publish permissions: #{publish['permissions']}")
  check(wf.dig('jobs', 'check', 'permissions') == { 'contents' => 'read' },
        'test job can write packages')
  strict = script('publish-agent-hub.yml', 'check', 'Require strict Portal-only startup contract')
  check(strict.include?('PORTAL_OIDC_ONLY=true') && strict.include?('PORTAL_OIDC_ONLY requires'),
        'tested image does not prove the strict Bridge auth contract')
  check(publish.dig('concurrency', 'cancel-in-progress') == false, 'a publish can be cancelled')
  publish.fetch('steps').each do |step|
    next unless step['uses']

    check(step['uses'].match?(/@[0-9a-f]{40}\z/), "publish action is not pinned: #{step['uses']}")
  end
  check(steps('publish-agent-hub.yml', 'publish').any? { |s| s['name'] == 'Record digest and verify anonymous pull' },
        'image visibility is unverified')
end

# --- release-ehpk.yml ---

test 'ci: builds source but only packs when a Bridge origin is declared' do
  ci_steps = steps('ci.yml', 'ci')
  syntax = ci_steps.index { |step| step['name'] == 'Check network syntax' }
  build = ci_steps.index { |step| step['name'] == 'Build app' }
  ready = ci_steps.index { |step| step['name'] == 'Check package readiness' }
  pack = ci_steps.index { |step| step['name'] == 'Pack .ehpk' }
  upload = ci_steps.index { |step| step['name'] == 'Upload .ehpk' }
  check([syntax, build, ready, pack, upload].none?(&:nil?) && syntax < build && build < ready && ready < pack && pack < upload,
        'network syntax and build must run before conditional package steps')
  check(ci_steps[ready]['run'].include?('check:allowlist -- --require-bridge'),
        'package readiness must require the Bridge origin')
  [pack, upload].each do |index|
    check(ci_steps[index]['if'] == "steps.package.outputs.ready == 'true'",
          'package and artifact steps must be conditional on readiness')
  end
end

test 'release-ehpk: attaching is opt-in' do
  input = triggers(workflow('release-ehpk.yml')).dig('workflow_dispatch', 'inputs', 'attach_to_draft_release')
  check(input.values_at('type', 'default') == ['boolean', false], "got #{input}")
  job = workflow('release-ehpk.yml').dig('jobs', 'draft-release')
  check(job['if'] == 'inputs.attach_to_draft_release', "draft-release runs on: #{job['if'].inspect}")
  check(job['permissions'] == { 'contents' => 'write' }, "permissions: #{job['permissions']}")
end

test 'release-ehpk: requires second HTTPS origin syntax before packing' do
  pack_steps = steps('release-ehpk.yml', 'pack')
  gate = pack_steps.index { |step| step['name'] == 'Require packaged network destinations' }
  build = pack_steps.index { |step| step['name'] == 'Pack .ehpk' }
  check(!gate.nil? && !build.nil? && gate < build, 'network gate must precede packaging')
  check(pack_steps[gate]['run'] == 'npm run check:allowlist -- --require-bridge',
        'network gate must require a bridge origin')
end

test 'release-ehpk: says the artifact of a run can be downloaded' do
  Dir.mktmpdir do |dir|
    summary = File.join(dir, 'summary.md')
    body = script('release-ehpk.yml', 'pack', 'Say why nothing was released')
    output, status = bash(body, { 'GITHUB_STEP_SUMMARY' => summary }, dir)
    check(status.success?, output)
    check(File.read(summary).include?('any signed-in GitHub user can download it'), File.read(summary))
  end
  [run_draft, run_draft(releases: [release(draft: true, assets: [ehpk(BUILT_DIGEST)])])].each do |run|
    check(run.summary.include?('The release is still a draft. This repository is public'), run.summary)
    check(run.summary.include?('artifact can be downloaded by any signed-in GitHub user'), run.summary)
  end
end

test 'release-ehpk: only the draft job takes the release lock' do
  wf = workflow('release-ehpk.yml')
  check(wf['concurrency'].nil? && wf.dig('jobs', 'pack', 'concurrency').nil?, 'dry runs share the lock')
  lock = wf.dig('jobs', 'draft-release', 'concurrency')
  check(lock == { 'group' => 'release-ehpk-draft', 'cancel-in-progress' => false }, "got #{lock.inspect}")
end

test 'draft: creates a draft pre-release at the built commit' do
  created(run_draft)
end

test 'draft: attaches only from main or the tag of the version' do
  created(run_draft(ref: 'refs/tags/v0.5.3', refs: [tag_ref('commit', BUILT)]))
  %w[refs/heads/feature/x refs/heads/main-2 refs/tags/v0.5.2 refs/tags/v0.5.30].each do |ref|
    run = run_draft(ref: ref)
    refused(run, %r{Attach only from main or v0\.5\.3, not #{ref}})
    check(run.calls.empty?, "#{ref}: expected no gh call, got #{run.calls}")
  end
end

test 'release-ehpk: replacing is opt-in' do
  input = triggers(workflow('release-ehpk.yml')).dig('workflow_dispatch', 'inputs', 'replace_asset')
  check(input.values_at('type', 'default') == ['boolean', false], "got #{input}")
  env = steps('release-ehpk.yml', 'draft-release').find { |s| s['env'] }.fetch('env')
  check(env['REPLACE_ASSET'] == '${{ inputs.replace_asset }}', "got #{env['REPLACE_ASSET'].inspect}")
end

test 'draft: attaches to a draft that has no .ehpk yet' do
  other = { 'name' => 'notes.txt', 'digest' => OLD_DIGEST }
  run = run_draft(releases: [release(draft: true, target: 'main', assets: [other])])
  attached(run, before: 'file none and target main')
end

test 'draft: leaves a draft that already holds this file' do
  run = run_draft(releases: [release(draft: true, assets: [ehpk(BUILT_DIGEST)])])
  check(run.ok, "expected success:\n#{run.output}")
  check(run.writes.empty?, "expected no release change, got #{run.writes}")
  check(run.summary.include?("already holds this file") && run.summary.include?("stays #{OTHER}"), run.summary)
end

test 'draft: will not replace a different .ehpk unless asked' do
  run = run_draft(releases: [release(draft: true, assets: [ehpk(OLD_DIGEST)])])
  refused(run, /different ci-companion\.ehpk \(#{OLD_DIGEST}, target #{OTHER}\)/)
  refused(run, /replace_asset=true/)
  refused(run_draft(releases: [release(draft: true, assets: [ehpk(nil)])]), /\(unknown, target/)
  refused(run_draft(releases: [release(draft: true, assets: [ehpk(OLD_DIGEST)])],
                    env: { 'REPLACE_ASSET' => 'false' }), /different/)
end

test 'draft: replaces the .ehpk when asked and records the old values' do
  run = run_draft(releases: [release(draft: true, assets: [ehpk(OLD_DIGEST)])],
                  env: { 'REPLACE_ASSET' => 'true' })
  attached(run, before: "file #{OLD_DIGEST} and target #{OTHER}")
  check(run.new_body.include?("(before: file #{OLD_DIGEST}, target #{OTHER})"), run.new_body)
end

test 'draft: replace_asset also moves the target under an identical file' do
  run = run_draft(releases: [release(draft: true, assets: [ehpk(BUILT_DIGEST)])],
                  env: { 'REPLACE_ASSET' => 'true' })
  attached(run, before: "target #{OTHER}")
end

test 'draft: puts the target back when the upload fails' do
  run = run_draft(releases: [release(draft: true, assets: [ehpk(OLD_DIGEST)])],
                  env: { 'REPLACE_ASSET' => 'true', 'FAKE_GH_FAIL' => 'release upload' })
  check(!run.ok, "expected the step to fail:\n#{run.said}")
  check(run.writes.map { |c| c[1] } == %w[edit upload edit], "got #{run.writes}")
  check(target_of(run.writes.last) == OTHER, "target not restored: #{run.writes.last}")
  check(run.new_body.nil?, "notes changed after a failed upload")
  check(run.summary.include?("file #{OLD_DIGEST} and target #{OTHER}"), run.summary)
end

test 'draft: refuses a published version' do
  refused(run_draft(releases: [release(draft: false)]), /already published/)
end

test 'draft: refuses a published version that also has a draft' do
  refused(run_draft(releases: [release(draft: true), release(draft: false)]), /already published/)
end

test 'draft: refuses two drafts' do
  refused(run_draft(releases: [release(draft: true), release(draft: true)]), /more than one draft/)
end

test 'draft: ignores releases of other tags' do
  created(run_draft(releases: [release(draft: false, tag: 'v0.5.2')],
                    refs: [tag_ref('commit', OTHER, tag: 'v0.5.30')]))
end

test 'draft: refuses an existing tag on another commit' do
  refused(run_draft(refs: [tag_ref('commit', OTHER)]), /Tag v0\.5\.3 is at #{OTHER}/)
end

test 'draft: accepts an existing tag on the built commit' do
  created(run_draft(refs: [tag_ref('commit', BUILT)]))
end

test 'draft: follows an annotated tag to its commit' do
  refs = [tag_ref('tag', 'c' * 40)]
  created(run_draft(refs: refs, tag_object: { 'object' => { 'sha' => BUILT } }))
  refused(run_draft(refs: refs, tag_object: { 'object' => { 'sha' => OTHER } }), /is at #{OTHER}/)
end

test 'draft: refuses a version that is not x.y.z' do
  run = run_draft(version: '0.5')
  refused(run, /not x\.y\.z/)
  check(run.calls.empty?, "expected no gh call, got #{run.calls}")
end

test 'draft: stops when the release list cannot be read' do
  run = run_draft(env: { 'FAKE_GH_FAIL' => 'api' })
  check(!run.ok, "expected the step to fail:\n#{run.output}")
  check(run.writes.empty?, "expected no release change, got #{run.writes}")
end

# --- deploy-er-connect.yml ---

test 'deploy-er-connect: a plain dispatch is a dry run' do
  wf = workflow('deploy-er-connect.yml')
  input = triggers(wf).dig('workflow_dispatch', 'inputs', 'dry_run')
  check(input.values_at('type', 'default') == ['boolean', true], "got #{input}")
  check(wf.dig('jobs', 'deploy', 'if') == "${{ !inputs.verify_only && !inputs.dry_run && github.ref == 'refs/heads/main' }}", "deploy runs on: #{wf.dig('jobs', 'deploy', 'if').inspect}")
  check(wf.dig('jobs', 'deploy', 'needs') == 'build', 'deploy does not wait for the checked build')
end

test 'deploy-er-connect: only explicit main-branch publish and verification jobs use Cloudflare' do
  wf = workflow('deploy-er-connect.yml')
  check(wf.dig('jobs', 'deploy', 'environment') == 'er-connect-production', 'deploy has no protected environment')
  check(wf['env'].nil?, 'workflow-wide env')
  check(triggers(wf).dig('workflow_dispatch', 'inputs', 'verify_only', 'default') == false, 'verification must be opt-in')
  check(wf.dig('jobs', 'build', 'if') == '${{ !inputs.verify_only }}', 'verification must skip the deploy bundle')
  verify = wf.dig('jobs', 'verify')
  check(verify['if'] == "github.ref == 'refs/heads/main' && inputs.verify_only", 'unsafe verify gate')
  check(verify['environment'] == { 'name' => 'er-connect-production', 'deployment' => false }, 'wrong verify environment')
  check(verify['steps'].none? { |s| s['uses'] || s['run'].include?('wrangler') }, 'verify job must only read')
  wf['jobs'].reject { |id, _| %w[deploy verify].include?(id) }.each do |id, job|
    check(job['environment'].nil?, "#{id} uses an environment")
    check(!job.to_s.include?('secrets.CLOUDFLARE'), "#{id} reads a Cloudflare secret")
  end
end

test 'deploy-er-connect: a dry run cannot cancel a deploy' do
  wf = workflow('deploy-er-connect.yml')
  check(wf['concurrency'].nil? && wf.dig('jobs', 'build', 'concurrency').nil?, 'dry runs share the lock')
  check(wf.dig('jobs', 'deploy', 'concurrency', 'cancel-in-progress') == false, 'a deploy can be cancelled')
end

test 'deploy-er-connect: says why a dry run deployed nothing' do
  step = steps('deploy-er-connect.yml', 'build').find { |s| s['name'] == 'Say why nothing was deployed' }
  check(step['if'] == '${{ inputs.dry_run }}', "runs on: #{step['if'].inspect}")
  Dir.mktmpdir do |dir|
    summary = File.join(dir, 'summary.md')
    output, status = bash(step['run'], { 'GITHUB_STEP_SUMMARY' => summary }, dir)
    check(status.success?, output)
    check(File.read(summary).include?('nothing was deployed'), File.read(summary))
  end
end

test 'deploy-er-connect: bundles the wrangler config and the built files' do
  Dir.mktmpdir do |dir|
    Dir.mkdir(File.join(dir, 'er-connect'))
    Dir.mkdir(File.join(dir, 'er-connect', 'dist'))
    File.write(File.join(dir, 'er-connect', 'wrangler.jsonc'), '{}')
    File.write(File.join(dir, 'er-connect', 'dist', 'index.html'), '<!doctype html>')
    File.write(File.join(dir, 'er-connect', '.npmrc'), 'registry')
    output, status = bash(script('deploy-er-connect.yml', 'build', 'Assemble the deploy bundle'), {}, dir)
    check(status.success?, output)
    got = Dir.chdir(File.join(dir, 'er-connect-site')) { Dir.glob('**/*', File::FNM_DOTMATCH).select { |f| File.file?(f) } }
    check(got.sort == %w[dist/index.html wrangler.jsonc], "bundle holds #{got}")
  end
end

test 'deploy-er-connect: a deploy without both secrets stops with the reason' do
  body = script('deploy-er-connect.yml', 'deploy', 'Check Cloudflare credentials')
  Dir.mktmpdir do |dir|
    [['', ''], ['set', ''], ['', 'set']].each do |token, account|
      output, status = bash(body, { 'CLOUDFLARE_API_TOKEN' => token, 'CLOUDFLARE_ACCOUNT_ID' => account }, dir)
      check(!status.success? && output.include?('er-connect-production environment'), output)
    end
    output, status = bash(body, { 'CLOUDFLARE_API_TOKEN' => 'set', 'CLOUDFLARE_ACCOUNT_ID' => 'set' }, dir)
    check(status.success?, output)
  end
end

abort "#{$failures} failed" if $failures.positive?
puts 'all passed'
