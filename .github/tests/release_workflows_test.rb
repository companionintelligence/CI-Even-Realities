# frozen_string_literal: true

# Runs the shell of the release workflows against a fake gh, and checks the
# gates around publishing. Needs ruby (standard library only), bash, jq and
# sha256sum, all present on ubuntu-latest.
#
#   ruby .github/tests/release_workflows_test.rb

require 'json'
require 'open3'
require 'tmpdir'
require 'yaml'

ROOT = File.expand_path('../..', __dir__)
WORKFLOWS = File.join(ROOT, '.github', 'workflows')
BUILT = 'a' * 40 # the commit the run under test builds
OTHER = 'b' * 40
PACKAGE = "EHPK package of this run\n"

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
  check(args[args.index('--target') + 1] == BUILT, "wrong target: #{args}")
end

# --- every workflow ---

Dir.glob(File.join(WORKFLOWS, '*.yml')).sort.each do |file|
  name = File.basename(file)

  test "#{name} starts by dispatch or schedule only" do
    extra = triggers(workflow(name)).keys - %w[workflow_dispatch schedule]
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

# --- release-ehpk.yml ---

test 'release-ehpk: attaching is opt-in' do
  input = triggers(workflow('release-ehpk.yml')).dig('workflow_dispatch', 'inputs', 'attach_to_draft_release')
  check(input.values_at('type', 'default') == ['boolean', false], "got #{input}")
  job = workflow('release-ehpk.yml').dig('jobs', 'draft-release')
  check(job['if'] == 'inputs.attach_to_draft_release', "draft-release runs on: #{job['if'].inspect}")
  check(job['permissions'] == { 'contents' => 'write' }, "permissions: #{job['permissions']}")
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

test 'draft: updates the file and target of an existing draft' do
  run = run_draft(releases: [release(draft: true)])
  check(run.ok, "expected success:\n#{run.output}")
  check(run.writes.map { |c| c[1] } == %w[upload edit], "got #{run.writes}")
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

abort "#{$failures} failed" if $failures.positive?
puts 'all passed'
