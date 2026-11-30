pipeline {
  agent any

  stages {
    stage('Client typecheck') {
      steps {
        sh 'node --version'
        sh 'npm ci'
        sh 'npx tsc --noEmit'
      }
    }

    stage('API tests') {
      steps {
        dir('server') {
          sh 'node --version'
          sh 'npm ci'
          sh 'npm test'
        }
      }
    }
  }
}
