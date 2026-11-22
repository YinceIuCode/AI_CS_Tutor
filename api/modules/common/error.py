class CodeJudgeError(Exception):
    pass


class NoDocker(CodeJudgeError):
    pass


class NoCodeJudge(CodeJudgeError):
    pass


class NoTestFound(CodeJudgeError):
    pass


class NoSubmission(CodeJudgeError):
    pass


class UnsupportedLanguage(CodeJudgeError):
    pass
