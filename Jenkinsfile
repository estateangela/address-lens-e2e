// Runs the Address Lens checks: triage-rule unit tests, API and UI tests, then latency.
// Parameters let the same pipeline test the public site (OWN_INSTANCE off: no provider lookups)
// or an instance started next to Jenkins (on: everything, including the rate-limit test).
pipeline {
  agent any

  parameters {
    string(name: 'BASE_URL', defaultValue: 'http://address-lens:8080', description: 'The Address Lens to test')
    booleanParam(name: 'OWN_INSTANCE', defaultValue: true, description: 'Allow provider lookups and the rate-limit test (never on the public site)')
    string(name: 'P95_BUDGET_MS', defaultValue: '300', description: 'Fail if a cheap endpoint p95 exceeds this')
  }

  options {
    timestamps()
    timeout(time: 20, unit: 'MINUTES')
    buildDiscarder(logRotator(numToKeepStr: '30'))
    disableConcurrentBuilds() // two runs would share the target's rate limit
  }

  environment {
    CI = 'true'
    BASE_URL = "${params.BASE_URL}"
    OWN_INSTANCE = "${params.OWN_INSTANCE ? '1' : '0'}"
    P95_BUDGET_MS = "${params.P95_BUDGET_MS}"
  }

  stages {
    stage('Install') {
      steps {
        sh 'node --version && npm ci --no-audit --no-fund'
        sh 'npx playwright install chromium'
      }
    }
    stage('Unit: triage rules') {
      steps { sh 'npm run test:unit' }
    }
    stage('E2E: API and UI') {
      steps { sh 'npx playwright test' }
    }
    stage('Latency') {
      steps { sh 'node scripts/latency.js' }
    }
  }

  post {
    always {
      junit allowEmptyResults: true, testResults: 'results/junit.xml'
      archiveArtifacts artifacts: 'results/**', allowEmptyArchive: true
      script {
        if (fileExists('results/triage.md')) {
          echo readFile('results/triage.md')
        }
      }
    }
  }
}
