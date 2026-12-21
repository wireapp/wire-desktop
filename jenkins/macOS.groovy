@NonCPS
def parseJson(def text) {
  new groovy.json.JsonSlurperClassic().parseText(text)
}

node("macos") {
  stage('Find Mac App Store certificate') {
    withCredentials([
      string(
        credentialsId: 'MACOS_KEYCHAIN_PASSWORD',
        variable: 'MACOS_KEYCHAIN_PASSWORD'
      )
    ]) {
      sh '''
        set +x
        KEYCHAIN="/Users/jenkins/Library/Keychains/login.keychain-db"

        security unlock-keychain \
          -p "$MACOS_KEYCHAIN_PASSWORD" \
          "$KEYCHAIN"

        echo "Apple Distribution certificate:"
        security find-certificate \
          -a \
          -c "Apple Distribution: Wire Swiss GmbH (EDF3JCE8BC)" \
          -Z \
          "$KEYCHAIN" || true

        echo "Usable Apple Distribution signing identity:"
        security find-identity \
          -v \
          -p codesigning \
          "$KEYCHAIN" |
          grep -F "Apple Distribution:" || true
      '''
    }
  }
}
