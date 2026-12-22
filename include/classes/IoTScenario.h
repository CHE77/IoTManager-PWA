#pragma once
#include "Global.h"
#include "classes/IoTItem.h"

#ifndef IOTM_LOCAL_SCENARIO_J2
#define IOTM_LOCAL_SCENARIO_J2 0
#endif

class IfExprAST; // Forward declaration

class ExprAST {
   public:
#if IOTM_LOCAL_SCENARIO_J2
    virtual const IoTValue* literal() const { return nullptr; }
    virtual bool writable() const { return false; }
#endif
    virtual ~ExprAST();
    virtual IoTValue *exec();
    virtual int setValue(IoTValue *val, bool generateEvent);  // ret 0 - установка значения не поддерживается наследником
    virtual bool hasEventIdName(uint32_t eventHash);
    
    // Безопасная проверка типа и уровня без RTTI
    virtual bool isIfExpr() const { return false; }
    virtual bool isTopLevel() const { return false; }
};

#if IOTM_LOCAL_SCENARIO_J2
namespace iotm_rpc { namespace scenario {
class Activation;
class Bindings;
struct CandidateInput {
    virtual int nextByte() = 0;
};
}}
#endif

namespace iotm_rpc { namespace scenario {
enum class ParseProblem : uint8_t {
    None, UnexpectedToken, ExpectedIf, ExpectedThen, ExpectedCommand,
    ExpectedOpenParen, ExpectedCloseParen, ArgumentSeparator, ExpectedCloseBlock,
    InvalidNumber, UnclosedString, Limit, Memory
};
}}

class IoTScenario {
    using Problem=iotm_rpc::scenario::ParseProblem;
#if IOTM_LOCAL_SCENARIO_J2
    friend class iotm_rpc::scenario::Activation;
    iotm_rpc::scenario::CandidateInput* _input = nullptr;
    iotm_rpc::scenario::Bindings* _bindings = nullptr;
    int _tokenLine = 1;
    bool _lastCR = false;
    Problem _problem = Problem::None;
    bool _updating = false;
    unsigned _tokens = 0;
    bool checking() const { return _input != nullptr; }
#else
    static bool checking() { return false; }
#endif
    void reject(Problem problem) {
#if IOTM_LOCAL_SCENARIO_J2
        if (_input && !_parseError) _problem=problem;
#else
        (void)problem;
#endif
        _parseError=true;
    }
    void parseRules();
    void reloadPending();
    String IdentifierStr;     
    uint32_t IdentifierHash;  
    String NumStr = "";       
    int LastChar;
    int curLine;

    int gettok();

    int CurTok;
    int getNextToken();

    std::vector<uint32_t> _condHashes;  
    int _ifDepth = 0;                   
    bool _parseError = false;

    // Указатель на текущий родительский if и ветку для вложенных конструкций
    IfExprAST *_currentParentIf = nullptr;
    bool _currentParentInElse = false;

    int GetTokPrecedence();
    ExprAST *Error(const String &Str,Problem problem=Problem::UnexpectedToken);

    ExprAST *ParseIdentifierExpr(bool callFromCondition);
    ExprAST *ParseNumberExpr(bool negative = false);
    ExprAST *ParseParenExpr(bool callFromCondition);
    ExprAST *ParseBracketsExpr(bool callFromCondition);
    ExprAST *ParseQuotesExpr();
    ExprAST *ParseIfExpr();
    ExprAST *ParsePrimary(bool callFromCondition);
    ExprAST *ParseBinOpRHS(int ExprPrec, ExprAST *LHS, bool callFromCondition);
    ExprAST *ParseExpression(bool callFromCondition);

    int getLastChar();
    fs::File file;

    std::vector<ExprAST *> _ifs;  // Все блоки if (и top-level, и вложенные)

    int _execDepth = 0;           
    String _pendingFileName = ""; 

    void clear();

   public:
    void addIfNode(ExprAST *node);
    void loadScenario(const String &fileName);
    void exec(const String &eventIdName);
    void exec(uint32_t eventHash);

    IoTScenario(const IoTScenario&) = delete;
    IoTScenario& operator=(const IoTScenario&) = delete;
    IoTScenario();
    ~IoTScenario();
};

